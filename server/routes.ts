import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { processInstanceSearchSchema, taskCompletionSchema } from "@shared/schema";
import { z } from "zod";

// Environment variables for Camunda configuration
const CAMUNDA_OPERATE_URL = process.env.CAMUNDA_OPERATE_URL || process.env.OPERATE_URL || 'http://localhost:8080';
const CAMUNDA_API_TOKEN = process.env.CAMUNDA_API_TOKEN || process.env.API_TOKEN || process.env.OPERATE_TOKEN || '';

interface CamundaProcessInstance {
  key: number;
  processVersion: number;
  processVersionTag?: string;
  bpmnProcessId: string;
  parentKey?: number;
  parentFlowNodeInstanceKey?: number;
  startDate: string;
  endDate?: string;
  state: 'ACTIVE' | 'COMPLETED' | 'CANCELED';
  incident: boolean;
  processDefinitionKey: number;
  tenantId?: string;
  parentProcessInstanceKey?: number;
}

interface CamundaTask {
  id: string;
  name?: string;
  assignee?: string;
  created: string;
  due?: string;
  followUp?: string;
  delegationState?: string;
  description?: string;
  executionId?: string;
  owner?: string;
  parentTaskId?: string;
  priority: number;
  processDefinitionId?: string;
  processInstanceId: string;
  taskDefinitionKey?: string;
  caseExecutionId?: string;
  caseInstanceId?: string;
  caseDefinitionId?: string;
  suspended: boolean;
  formKey?: string;
  tenantId?: string;
}

async function fetchFromCamunda(endpoint: string, options: RequestInit = {}): Promise<any> {
  const url = `${CAMUNDA_OPERATE_URL}${endpoint}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {})
  };

  if (CAMUNDA_API_TOKEN) {
    headers['Authorization'] = `Bearer ${CAMUNDA_API_TOKEN}`;
  }

  try {
    const response = await fetch(url, {
      ...options,
      headers
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Camunda API error (${response.status}): ${errorText}`);
    }

    return await response.json();
  } catch (error) {
    console.error(`Failed to fetch from Camunda ${endpoint}:`, error);
    throw error;
  }
}

async function syncProcessInstancesFromCamunda(): Promise<void> {
  try {
    // Fetch active process instances from Camunda
    const camundaResponse = await fetchFromCamunda('/v1/process-instances/search', {
      method: 'POST',
      body: JSON.stringify({
        filter: { state: 'ACTIVE' },
        size: 100,
        sort: [{ field: 'startDate', order: 'DESC' }]
      })
    });

    const camundaInstances: CamundaProcessInstance[] = camundaResponse.items || [];

    // Sync each process instance to local storage
    for (const camundaInstance of camundaInstances) {
      const existing = await storage.getProcessInstance(camundaInstance.key.toString());
      
      const processInstanceData = {
        key: camundaInstance.key.toString(),
        processVersion: camundaInstance.processVersion,
        processVersionTag: camundaInstance.processVersionTag || null,
        bpmnProcessId: camundaInstance.bpmnProcessId,
        parentKey: camundaInstance.parentKey?.toString() || null,
        parentFlowNodeInstanceKey: camundaInstance.parentFlowNodeInstanceKey?.toString() || null,
        startDate: new Date(camundaInstance.startDate),
        endDate: camundaInstance.endDate ? new Date(camundaInstance.endDate) : null,
        state: camundaInstance.state,
        incident: camundaInstance.incident,
        processDefinitionKey: camundaInstance.processDefinitionKey.toString(),
        tenantId: camundaInstance.tenantId || null,
        parentProcessInstanceKey: camundaInstance.parentProcessInstanceKey?.toString() || null,
        variables: null
      };

      if (existing) {
        await storage.updateProcessInstance(camundaInstance.key.toString(), processInstanceData);
      } else {
        await storage.createProcessInstance(processInstanceData);
      }

      // Fetch and sync tasks for this process instance
      await syncTasksForProcessInstance(camundaInstance.key.toString());
    }
  } catch (error) {
    console.error('Failed to sync process instances from Camunda:', error);
    throw error;
  }
}

async function syncTasksForProcessInstance(processInstanceId: string): Promise<void> {
  try {
    // Note: This is a simplified approach. In a real implementation, 
    // you might need to use Camunda's Task API or Zeebe API depending on your setup
    const taskResponse = await fetchFromCamunda('/v1/tasks/search', {
      method: 'POST',
      body: JSON.stringify({
        filter: { 
          processInstanceId: processInstanceId,
          state: 'CREATED'
        },
        size: 100
      })
    }).catch(() => ({ items: [] })); // Gracefully handle if tasks endpoint is not available

    const camundaTasks: CamundaTask[] = taskResponse.items || [];

    for (const camundaTask of camundaTasks) {
      const existing = await storage.getTask(camundaTask.id);
      
      const taskData = {
        name: camundaTask.name || 'Unnamed Task',
        assignee: camundaTask.assignee || null,
        created: new Date(camundaTask.created),
        due: camundaTask.due ? new Date(camundaTask.due) : null,
        followUp: camundaTask.followUp ? new Date(camundaTask.followUp) : null,
        delegationState: camundaTask.delegationState || null,
        description: camundaTask.description || null,
        executionId: camundaTask.executionId || null,
        owner: camundaTask.owner || null,
        parentTaskId: camundaTask.parentTaskId || null,
        priority: camundaTask.priority || 50,
        processDefinitionId: camundaTask.processDefinitionId || null,
        processInstanceId: camundaTask.processInstanceId,
        taskDefinitionKey: camundaTask.taskDefinitionKey || null,
        caseExecutionId: camundaTask.caseExecutionId || null,
        caseInstanceId: camundaTask.caseInstanceId || null,
        caseDefinitionId: camundaTask.caseDefinitionId || null,
        suspended: camundaTask.suspended || false,
        formKey: camundaTask.formKey || null,
        tenantId: camundaTask.tenantId || null,
        state: 'CREATED',
        variables: null
      };

      if (existing) {
        await storage.updateTask(camundaTask.id, taskData);
      } else {
        await storage.createTask(taskData);
      }
    }
  } catch (error) {
    console.error(`Failed to sync tasks for process instance ${processInstanceId}:`, error);
    // Don't throw here to avoid breaking the whole sync process
  }
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Get process instances with their tasks
  app.get("/api/process-instances", async (req, res) => {
    try {
      // Try to sync from Camunda first, but don't fail if it's not available
      try {
        await syncProcessInstancesFromCamunda();
      } catch (camundaError) {
        console.log('Camunda not available, using local data:', (camundaError as Error).message);
      }
      
      const processInstances = await storage.getProcessInstances({ state: 'ACTIVE' });
      
      // Attach tasks to each process instance
      const processInstancesWithTasks = await Promise.all(
        processInstances.map(async (instance) => {
          const tasks = await storage.getTasksForProcessInstance(instance.key);
          return {
            ...instance,
            tasks: tasks.filter(task => task.state === 'CREATED') // Only active tasks
          };
        })
      );

      res.json(processInstancesWithTasks);
    } catch (error) {
      console.error('Error fetching process instances:', error);
      res.status(500).json({ 
        message: 'Failed to fetch process instances', 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
    }
  });

  // Get stats
  app.get("/api/stats", async (req, res) => {
    try {
      const stats = await storage.getStats();
      res.json(stats);
    } catch (error) {
      console.error('Error fetching stats:', error);
      res.status(500).json({ 
        message: 'Failed to fetch statistics',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // Complete a task
  app.post("/api/tasks/:taskId/complete", async (req, res) => {
    try {
      const { taskId } = req.params;
      const validatedData = taskCompletionSchema.parse(req.body);

      // First, try to complete the task in Camunda
      if (CAMUNDA_API_TOKEN) {
        try {
          await fetchFromCamunda(`/v1/tasks/${taskId}/complete`, {
            method: 'POST',
            body: JSON.stringify(validatedData)
          });
        } catch (camundaError) {
          console.error('Failed to complete task in Camunda:', camundaError);
          // Continue with local update even if Camunda fails
        }
      }

      // Update task status locally
      const updatedTask = await storage.updateTask(taskId, { 
        state: 'COMPLETED',
        variables: validatedData.variables || null 
      });

      res.json({ success: true, task: updatedTask });
    } catch (error) {
      console.error('Error completing task:', error);
      if (error instanceof z.ZodError) {
        res.status(400).json({ 
          message: 'Invalid request data', 
          errors: error.errors 
        });
      } else {
        res.status(500).json({ 
          message: 'Failed to complete task',
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }
  });

  // Get a specific task
  app.get("/api/tasks/:taskId", async (req, res) => {
    try {
      const { taskId } = req.params;
      const task = await storage.getTask(taskId);
      
      if (!task) {
        return res.status(404).json({ message: 'Task not found' });
      }

      res.json(task);
    } catch (error) {
      console.error('Error fetching task:', error);
      res.status(500).json({ 
        message: 'Failed to fetch task',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // Search process instances (for advanced filtering)
  app.post("/api/process-instances/search", async (req, res) => {
    try {
      const validatedData = processInstanceSearchSchema.parse(req.body);
      
      // Sync from Camunda with the provided filter
      const camundaResponse = await fetchFromCamunda('/v1/process-instances/search', {
        method: 'POST',
        body: JSON.stringify(validatedData)
      });

      res.json(camundaResponse);
    } catch (error) {
      console.error('Error searching process instances:', error);
      if (error instanceof z.ZodError) {
        res.status(400).json({ 
          message: 'Invalid search parameters', 
          errors: error.errors 
        });
      } else {
        res.status(500).json({ 
          message: 'Failed to search process instances',
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }
  });

  // Force refresh from Camunda
  app.post("/api/sync", async (req, res) => {
    try {
      await syncProcessInstancesFromCamunda();
      res.json({ success: true, message: 'Successfully synced with Camunda' });
    } catch (error) {
      console.error('Error syncing with Camunda:', error);
      res.status(500).json({ 
        message: 'Failed to sync with Camunda',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
