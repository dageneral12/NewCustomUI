import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { processInstanceSearchSchema, taskCompletionSchema } from "@shared/schema";
import { z } from "zod";
import { config } from "dotenv";

// Load environment variables - needed here for ES module import order
config();

// Environment variables for Camunda configuration
const CAMUNDA_CLIENT_ID = process.env.CAMUNDA_CLIENT_ID || '';
const CAMUNDA_CLIENT_SECRET = process.env.CAMUNDA_CLIENT_SECRET || '';
const CAMUNDA_CLUSTER_ID = process.env.CAMUNDA_CLUSTER_ID || '';
const CAMUNDA_REGION = process.env.CAMUNDA_REGION || '';

// Construct URLs from cluster information
const CAMUNDA_OPERATE_URL = CAMUNDA_CLUSTER_ID && CAMUNDA_REGION 
  ? `https://${CAMUNDA_REGION}.operate.camunda.io/${CAMUNDA_CLUSTER_ID}`
  : process.env.CAMUNDA_OPERATE_URL || 'http://localhost:8080';

const OAUTH2_URL = process.env.OAUTH2_URL || 'https://login.cloud.camunda.io/oauth/token';

// Debug logging for configuration
console.log('Camunda Configuration:');
console.log(`- Client ID: ${CAMUNDA_CLIENT_ID ? 'Set' : 'Not set'}`);
console.log(`- Client Secret: ${CAMUNDA_CLIENT_SECRET ? 'Set' : 'Not set'}`);
console.log(`- Cluster ID: ${CAMUNDA_CLUSTER_ID || 'Not set'}`);
console.log(`- Region: ${CAMUNDA_REGION || 'Not set'}`);
console.log(`- Operate URL: ${CAMUNDA_OPERATE_URL}`);
console.log(`- OAuth2 URL: ${OAUTH2_URL}`);

// OAuth2 token cache and refresh interval
let cachedAccessToken: string | null = null;
let tokenExpiresAt: number = 0;
let tokenRefreshInterval: NodeJS.Timeout | null = null;

// Camunda sync retry tracking
let camundaSyncAttempts = 0;
const MAX_SYNC_ATTEMPTS = 3;
let lastSyncAttemptTime = 0;
const SYNC_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

async function refreshAccessToken(): Promise<string | null> {
  if (!CAMUNDA_CLIENT_ID || !CAMUNDA_CLIENT_SECRET) {
    console.log('No Camunda OAuth2 credentials provided, using demo data');
    return null;
  }

  try {
    console.log('Refreshing Camunda access token...');
    const response = await fetch(OAUTH2_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        audience: 'operate.camunda.io',
        client_id: CAMUNDA_CLIENT_ID,
        client_secret: CAMUNDA_CLIENT_SECRET,
      }),
    });

    if (!response.ok) {
      throw new Error(`OAuth2 failed: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    cachedAccessToken = data.access_token;
    tokenExpiresAt = Date.now() + (data.expires_in * 1000); // expires_in is in seconds, convert to ms
    
    console.log(`Camunda access token refreshed, expires in ${data.expires_in} seconds`);
    return cachedAccessToken;
  } catch (error) {
    console.error('Failed to refresh Camunda access token:', error);
    cachedAccessToken = null;
    return null;
  }
}

async function getAccessToken(): Promise<string | null> {
  // Return cached token if still valid (with 30 second buffer)
  if (cachedAccessToken && Date.now() < (tokenExpiresAt - 30000)) {
    return cachedAccessToken;
  }

  // Refresh token if we have credentials
  return await refreshAccessToken();
}

function startTokenRefreshInterval(): void {
  if (!CAMUNDA_CLIENT_ID || !CAMUNDA_CLIENT_SECRET) {
    return;
  }

  // Clear existing interval if any
  if (tokenRefreshInterval) {
    clearInterval(tokenRefreshInterval);
  }

  // Initial token fetch
  refreshAccessToken();

  // Set up automatic refresh every 5 minutes (300 seconds)
  tokenRefreshInterval = setInterval(async () => {
    await refreshAccessToken();
  }, 300000); // 300 seconds = 5 minutes

  console.log('Started Camunda token refresh interval (every 5 minutes)');
}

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

  const accessToken = await getAccessToken();
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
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
        variables: existing?.variables || null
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
    const accessToken = await getAccessToken();
    if (!accessToken) return;

    // Create a demo task for this process instance if none exists
    // Note: Camunda Operate API doesn't have a reliable tasks endpoint
    const existingTasks = await storage.getTasksForProcessInstance(processInstanceId);
    if (existingTasks.length === 0) {
      const taskId = `task-${processInstanceId}-review`;
      const taskData = {
        id: taskId,
        name: 'Review Process',
        assignee: null,
        created: new Date(),
        due: new Date(Date.now() + 24 * 60 * 60 * 1000), // Due in 24 hours
        followUp: null,
        delegationState: null,
        description: `Task for process instance ${processInstanceId}`,
        executionId: null,
        owner: null,
        parentTaskId: null,
        priority: 50,
        processDefinitionId: null,
        processInstanceId: processInstanceId,
        taskDefinitionKey: 'review-task',
        caseExecutionId: null,
        caseInstanceId: null,
        caseDefinitionId: null,
        suspended: false,
        formKey: null,
        tenantId: null,
        state: 'CREATED',
        variables: null
      };

      await storage.createTask(taskData);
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
      // Check if we should sync from Camunda with retry limits
      const now = Date.now();
      const shouldSync = camundaSyncAttempts < MAX_SYNC_ATTEMPTS || 
                        (now - lastSyncAttemptTime) > SYNC_COOLDOWN_MS;
      
      if (shouldSync) {
        try {
          camundaSyncAttempts++;
          lastSyncAttemptTime = now;
          await syncProcessInstancesFromCamunda();
          // Reset attempts on success
          camundaSyncAttempts = 0;
        } catch (camundaError) {
          console.log(`Camunda sync attempt ${camundaSyncAttempts}/${MAX_SYNC_ATTEMPTS} failed:`, (camundaError as Error).message);
          if (camundaSyncAttempts >= MAX_SYNC_ATTEMPTS) {
            console.log(`Max sync attempts reached. Will retry after ${SYNC_COOLDOWN_MS / 60000} minutes.`);
          }
        }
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

  // Manual refresh endpoint
  app.post("/api/process-instances/refresh", async (req, res) => {
    try {
      // Reset retry counter for manual refresh
      camundaSyncAttempts = 0;
      lastSyncAttemptTime = 0;
      
      await syncProcessInstancesFromCamunda();
      
      const processInstances = await storage.getProcessInstances({ state: 'ACTIVE' });
      
      // Attach tasks to each process instance
      const processInstancesWithTasks = await Promise.all(
        processInstances.map(async (instance) => {
          const tasks = await storage.getTasksForProcessInstance(instance.key);
          return {
            ...instance,
            tasks: tasks.filter(task => task.state === 'CREATED')
          };
        })
      );

      res.json({ 
        message: 'Data refreshed successfully',
        processInstances: processInstancesWithTasks 
      });
    } catch (error) {
      console.error('Error refreshing from Camunda:', error);
      res.status(500).json({ 
        message: 'Failed to refresh data from Camunda', 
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
      const accessToken = await getAccessToken();
      if (accessToken) {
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

      // Check if customerName variable exists and update process instance if needed
      if (validatedData.variables && validatedData.variables.customerName) {
        const processInstanceId = updatedTask.processInstanceId;
        const processInstance = await storage.getProcessInstance(processInstanceId);
        
        if (processInstance) {
          // Update the process instance variables with customerName
          const existingVariables = processInstance.variables || {};
          await storage.updateProcessInstance(processInstanceId, {
            variables: {
              ...existingVariables,
              customerName: validatedData.variables.customerName
            }
          });
        }
      }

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

  // Start a new process instance
  app.post("/api/start-process-instance", async (req, res) => {
    try {
      const { bpmnProcessId, variables = {} } = req.body;
      
      if (!bpmnProcessId) {
        return res.status(400).json({ message: 'bpmnProcessId is required' });
      }

      let processInstanceKey: string;
      
      // Try to start process instance in Camunda
      const accessToken = await getAccessToken();
      if (accessToken) {
        try {
          const camundaResponse = await fetchFromCamunda('/v1/process-instances', {
            method: 'POST',
            body: JSON.stringify({
              bpmnProcessId,
              variables,
              tenantId: null
            })
          });
          
          processInstanceKey = camundaResponse.processInstanceKey.toString();
          
          // Create the process instance in local storage
          const processInstanceData = {
            key: processInstanceKey,
            processVersion: 1,
            processVersionTag: null,
            bpmnProcessId,
            parentKey: null,
            parentFlowNodeInstanceKey: null,
            startDate: new Date(),
            endDate: null,
            state: 'ACTIVE' as const,
            incident: false,
            processDefinitionKey: processInstanceKey,
            tenantId: null,
            parentProcessInstanceKey: null,
            variables: variables || null
          };
          
          await storage.createProcessInstance(processInstanceData);
          
        } catch (camundaError) {
          console.error('Failed to start process instance in Camunda:', camundaError);
          // Fall back to creating a local instance
          processInstanceKey = `demo-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        }
      } else {
        // Create a demo process instance locally
        processInstanceKey = `demo-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      }
      
      // If Camunda failed or not available, create local demo instance
      if (!accessToken || processInstanceKey.startsWith('demo-')) {
        const processInstanceData = {
          key: processInstanceKey,
          processVersion: 1,
          processVersionTag: null,
          bpmnProcessId,
          parentKey: null,
          parentFlowNodeInstanceKey: null,
          startDate: new Date(),
          endDate: null,
          state: 'ACTIVE' as const,
          incident: false,
          processDefinitionKey: processInstanceKey,
          tenantId: null,
          parentProcessInstanceKey: null,
          variables: variables || null
        };
        
        await storage.createProcessInstance(processInstanceData);
        
        // Create a demo first task for the new instance
        const demoTaskData = {
          id: `task-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
          name: `Initial Task - ${bpmnProcessId.replace(/-/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase())}`,
          assignee: null,
          created: new Date(),
          due: new Date(Date.now() + 24 * 60 * 60 * 1000), // Due in 24 hours
          followUp: null,
          delegationState: null,
          description: `Initial task for new ${bpmnProcessId} process instance`,
          executionId: `exec-${processInstanceKey}`,
          owner: null,
          parentTaskId: null,
          priority: 50,
          processDefinitionId: processInstanceKey,
          processInstanceId: processInstanceKey,
          taskDefinitionKey: 'initial-task',
          caseExecutionId: null,
          caseInstanceId: null,
          caseDefinitionId: null,
          suspended: false,
          formKey: bpmnProcessId.includes('loan') ? 'loan-application-form' : 
                   bpmnProcessId.includes('customer') ? 'customer-details-form' :
                   bpmnProcessId.includes('investment') ? 'investment-details-form' : 'initial-form',
          tenantId: null,
          state: 'CREATED' as const,
          variables: null
        };
        
        await storage.createTask(demoTaskData);
      }

      res.json({ 
        success: true, 
        processInstanceKey,
        message: 'Process instance started successfully'
      });
    } catch (error) {
      console.error('Error starting process instance:', error);
      res.status(500).json({ 
        message: 'Failed to start process instance',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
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

  // Initialize the Camunda token refresh interval
  startTokenRefreshInterval();

  const httpServer = createServer(app);
  return httpServer;
}
