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

const CAMUNDA_REST_API_URL = CAMUNDA_CLUSTER_ID && CAMUNDA_REGION 
  ? `https://${CAMUNDA_REGION}.zeebe.camunda.io/${CAMUNDA_CLUSTER_ID}`
  : process.env.CAMUNDA_REST_API_URL || 'http://localhost:8080';

const CAMUNDA_TASKLIST_URL = CAMUNDA_CLUSTER_ID && CAMUNDA_REGION 
  ? `https://${CAMUNDA_REGION}.tasklist.camunda.io/${CAMUNDA_CLUSTER_ID}`
  : process.env.CAMUNDA_TASKLIST_URL || 'http://localhost:8080';

const OAUTH2_URL = process.env.OAUTH2_URL || 'https://login.cloud.camunda.io/oauth/token';

// Debug logging for configuration
console.log('Camunda Configuration:');
console.log(`- Client ID: ${CAMUNDA_CLIENT_ID ? 'Set' : 'Not set'}`);
console.log(`- Client Secret: ${CAMUNDA_CLIENT_SECRET ? 'Set' : 'Not set'}`);
console.log(`- Cluster ID: ${CAMUNDA_CLUSTER_ID || 'Not set'}`);
console.log(`- Region: ${CAMUNDA_REGION || 'Not set'}`);
console.log(`- Operate URL: ${CAMUNDA_OPERATE_URL}`);
console.log(`- REST API URL: ${CAMUNDA_REST_API_URL}`);
console.log(`- Tasklist URL: ${CAMUNDA_TASKLIST_URL}`);
console.log(`- OAuth2 URL: ${OAUTH2_URL}`);

// OAuth2 token cache and refresh interval
let operateAccessToken: string | null = null;
let operateTokenExpiresAt: number = 0;
let restApiAccessToken: string | null = null;
let restApiTokenExpiresAt: number = 0;
let tasklistAccessToken: string | null = null;
let tasklistTokenExpiresAt: number = 0;
let tokenRefreshInterval: NodeJS.Timeout | null = null;

// Camunda sync retry tracking
let camundaSyncAttempts = 0;
const MAX_SYNC_ATTEMPTS = 3;
let lastSyncAttemptTime = 0;
const SYNC_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

async function refreshOperateAccessToken(): Promise<string | null> {
  if (!CAMUNDA_CLIENT_ID || !CAMUNDA_CLIENT_SECRET) {
    console.log('No Camunda OAuth2 credentials provided, using demo data');
    return null;
  }

  try {
    console.log('Refreshing Camunda Operate access token...');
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
    operateAccessToken = data.access_token;
    operateTokenExpiresAt = Date.now() + (data.expires_in * 1000);
    
    console.log(`Camunda Operate access token refreshed, expires in ${data.expires_in} seconds`);
    return operateAccessToken;
  } catch (error) {
    console.error('Failed to refresh Camunda Operate access token:', error);
    operateAccessToken = null;
    return null;
  }
}

async function refreshRestApiAccessToken(): Promise<string | null> {
  if (!CAMUNDA_CLIENT_ID || !CAMUNDA_CLIENT_SECRET) {
    console.log('No Camunda OAuth2 credentials provided, using demo data');
    return null;
  }

  try {
    console.log('Refreshing Camunda REST API access token...');
    const response = await fetch(OAUTH2_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        audience: 'zeebe.camunda.io',
        client_id: CAMUNDA_CLIENT_ID,
        client_secret: CAMUNDA_CLIENT_SECRET,
      }),
    });

    if (!response.ok) {
      throw new Error(`OAuth2 failed: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    restApiAccessToken = data.access_token;
    restApiTokenExpiresAt = Date.now() + (data.expires_in * 1000);
    
    console.log(`Camunda REST API access token refreshed, expires in ${data.expires_in} seconds`);
    return restApiAccessToken;
  } catch (error) {
    console.error('Failed to refresh Camunda REST API access token:', error);
    restApiAccessToken = null;
    return null;
  }
}

async function refreshTasklistAccessToken(): Promise<string | null> {
  if (!CAMUNDA_CLIENT_ID || !CAMUNDA_CLIENT_SECRET) {
    console.log('No Camunda OAuth2 credentials provided, using demo data');
    return null;
  }

  try {
    console.log('Refreshing Camunda Tasklist access token...');
    const response = await fetch(OAUTH2_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        audience: 'tasklist.camunda.io',
        client_id: CAMUNDA_CLIENT_ID,
        client_secret: CAMUNDA_CLIENT_SECRET,
      }),
    });

    if (!response.ok) {
      throw new Error(`OAuth2 failed: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    tasklistAccessToken = data.access_token;
    tasklistTokenExpiresAt = Date.now() + (data.expires_in * 1000);
    
    console.log(`Camunda Tasklist access token refreshed, expires in ${data.expires_in} seconds`);
    return tasklistAccessToken;
  } catch (error) {
    console.error('Failed to refresh Camunda Tasklist access token:', error);
    tasklistAccessToken = null;
    return null;
  }
}

async function getOperateAccessToken(): Promise<string | null> {
  // Return cached token if still valid (with 30 second buffer)
  if (operateAccessToken && Date.now() < (operateTokenExpiresAt - 30000)) {
    return operateAccessToken;
  }

  // Refresh token if we have credentials
  return await refreshOperateAccessToken();
}

async function getRestApiAccessToken(): Promise<string | null> {
  // Return cached token if still valid (with 30 second buffer)
  if (restApiAccessToken && Date.now() < (restApiTokenExpiresAt - 30000)) {
    return restApiAccessToken;
  }

  // Refresh token if we have credentials
  return await refreshRestApiAccessToken();
}

async function getTasklistAccessToken(): Promise<string | null> {
  // Return cached token if still valid (with 30 second buffer)
  if (tasklistAccessToken && Date.now() < (tasklistTokenExpiresAt - 30000)) {
    return tasklistAccessToken;
  }

  // Refresh token if we have credentials
  return await refreshTasklistAccessToken();
}

function startTokenRefreshInterval(): void {
  if (!CAMUNDA_CLIENT_ID || !CAMUNDA_CLIENT_SECRET) {
    return;
  }

  // Clear existing interval if any
  if (tokenRefreshInterval) {
    clearInterval(tokenRefreshInterval);
  }

  // Initial token fetch for all services
  refreshOperateAccessToken();
  refreshRestApiAccessToken();
  refreshTasklistAccessToken();

  // Set up automatic refresh every 5 minutes (300 seconds)
  tokenRefreshInterval = setInterval(async () => {
    await refreshOperateAccessToken();
    await refreshRestApiAccessToken();
    await refreshTasklistAccessToken();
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

async function fetchFromCamundaRestAPI(endpoint: string, options: RequestInit = {}): Promise<any> {
  const accessToken = await getRestApiAccessToken();
  if (!accessToken) {
    throw new Error('No REST API access token available');
  }

  const url = `${CAMUNDA_REST_API_URL}${endpoint}`;
  console.log(`Making REST API request to: ${url}`);

  const response = await fetch(url, {
    ...options,
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error(`REST API error (${response.status}):`, errorBody);
    throw new Error(`Camunda REST API error (${response.status}): ${errorBody}`);
  }

  // Check if response has content before trying to parse JSON
  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    return response.json();
  }
  
  // For 204 No Content responses, return null
  if (response.status === 204) {
    return null;
  }
  
  return response.text();
}

async function fetchFromCamundaTasklist(endpoint: string, options: RequestInit = {}): Promise<any> {
  const accessToken = await getTasklistAccessToken();
  if (!accessToken) {
    throw new Error('No Tasklist access token available');
  }

  const url = `${CAMUNDA_TASKLIST_URL}${endpoint}`;
  console.log(`Making Tasklist API request to: ${url}`);

  const response = await fetch(url, {
    ...options,
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error(`Tasklist API error (${response.status}):`, errorBody);
    throw new Error(`Camunda Tasklist API error (${response.status}): ${errorBody}`);
  }

  return response.json();
}

async function fetchFromCamunda(endpoint: string, options: RequestInit = {}): Promise<any> {
  const url = `${CAMUNDA_OPERATE_URL}${endpoint}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {})
  };

  const accessToken = await getOperateAccessToken();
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
    
    // Get current active process instance keys from Camunda
    const activeInstanceKeys = new Set(camundaInstances.map(instance => instance.key.toString()));
    
    // Remove process instances that are no longer active in Camunda
    const allLocalInstances = await storage.getProcessInstances();
    for (const localInstance of allLocalInstances) {
      if (!activeInstanceKeys.has(localInstance.key)) {
        // Also delete all tasks for this process instance
        const instanceTasks = await storage.getTasksForProcessInstance(localInstance.key);
        for (const task of instanceTasks) {
          await storage.deleteTask(task.id);
        }
        await storage.deleteProcessInstance(localInstance.key);
      }
    }

    // Fetch process definitions to get proper process names
    const processDefinitionsResponse = await fetchFromCamunda('/v1/process-definitions/search', {
      method: 'POST',
      body: JSON.stringify({
        size: 100,
        sort: [{ field: 'key', order: 'DESC' }]
      })
    });

    const processDefinitions = processDefinitionsResponse.items || [];
    const processDefinitionMap = new Map();
    
    // Create a map of process definition keys to names
    for (const definition of processDefinitions) {
      processDefinitionMap.set(definition.key.toString(), definition.name || definition.bpmnProcessId);
    }

    // Sync each process instance to local storage
    for (const camundaInstance of camundaInstances) {
      const existing = await storage.getProcessInstance(camundaInstance.key.toString());
      
      // Get the process name from the definition map
      const processName = processDefinitionMap.get(camundaInstance.processDefinitionKey.toString()) || camundaInstance.bpmnProcessId;
      
      // Fetch process variables from Camunda
      let processVariables = null;
      try {
        const variablesResponse = await fetchFromCamunda(`/v1/variables/search`, {
          method: 'POST',
          body: JSON.stringify({
            filter: { 
              processInstanceKey: camundaInstance.key.toString(),
              scopeKey: camundaInstance.key.toString()
            },
            size: 100
          })
        });
        
        // Convert variables array to object
        if (variablesResponse.items && variablesResponse.items.length > 0) {
          processVariables = {};
          for (const variable of variablesResponse.items) {
            if (variable.name) {
              (processVariables as Record<string, any>)[variable.name] = variable.value;
            }
          }
        }
      } catch (variableError) {
        console.error(`Failed to fetch variables for process instance ${camundaInstance.key}:`, variableError);
        // Keep existing variables if fetch fails
        processVariables = existing?.variables || null;
      }
      
      const processInstanceData = {
        key: camundaInstance.key.toString(),
        processVersion: camundaInstance.processVersion,
        processVersionTag: camundaInstance.processVersionTag || null,
        bpmnProcessId: camundaInstance.bpmnProcessId,
        processName: processName, // Add the actual process name
        parentKey: camundaInstance.parentKey?.toString() || null,
        parentFlowNodeInstanceKey: camundaInstance.parentFlowNodeInstanceKey?.toString() || null,
        startDate: new Date(camundaInstance.startDate),
        endDate: camundaInstance.endDate ? new Date(camundaInstance.endDate) : null,
        state: camundaInstance.state,
        incident: camundaInstance.incident,
        processDefinitionKey: camundaInstance.processDefinitionKey.toString(),
        tenantId: camundaInstance.tenantId || null,
        parentProcessInstanceKey: camundaInstance.parentProcessInstanceKey?.toString() || null,
        variables: processVariables
      };

      if (existing) {
        await storage.updateProcessInstance(camundaInstance.key.toString(), processInstanceData);
      } else {
        await storage.createProcessInstance(processInstanceData);
      }

      // Note: Tasks will be synced in batch after all process instances are processed
    }

    // Batch sync all tasks once instead of per process instance
    await syncAllTasksFromTasklist();
  } catch (error) {
    console.error('Failed to sync process instances from Camunda:', error);
    throw error;
  }
}

function generateDefaultFormForTask(task: any): any {
  const formComponents = [];
  
  // Generate form based on task name or process context
  if (task.name?.toLowerCase().includes('prufund') || task.processName?.toLowerCase().includes('prufund')) {
    // PrufundMonthlyReturns specific form
    formComponents.push({
      key: 'startPrufund',
      label: 'Start Prufund Option',
      type: 'select',
      values: [
        { value: 'option1', label: 'Option 1' },
        { value: 'option2', label: 'Option 2' },
        { value: 'option3', label: 'Option 3' }
      ],
      validate: { required: true }
    });
    
    formComponents.push({
      key: 'monthlyAmount',
      label: 'Monthly Amount',
      type: 'number',
      validate: { required: true }
    });
  } else if (task.name?.toLowerCase().includes('approval') || task.name?.toLowerCase().includes('decision')) {
    // Approval/Decision forms
    formComponents.push({
      key: 'decision',
      label: 'Decision',
      type: 'select',
      values: [
        { value: 'approve', label: 'Approve' },
        { value: 'reject', label: 'Reject' },
        { value: 'review', label: 'Request Review' }
      ],
      validate: { required: true }
    });
  } else if (task.name?.toLowerCase().includes('review') || task.name?.toLowerCase().includes('check')) {
    // Review forms
    formComponents.push({
      key: 'reviewStatus',
      label: 'Review Status',
      type: 'select',
      values: [
        { value: 'completed', label: 'Completed' },
        { value: 'needs-attention', label: 'Needs Attention' },
        { value: 'escalate', label: 'Escalate' }
      ],
      validate: { required: true }
    });
  } else {
    // Generic form
    formComponents.push({
      key: 'status',
      label: 'Status',
      type: 'select',
      values: [
        { value: 'completed', label: 'Completed' },
        { value: 'pending', label: 'Pending' },
        { value: 'rejected', label: 'Rejected' }
      ],
      validate: { required: true }
    });
  }
  
  // Always add comments field
  formComponents.push({
    key: 'comments',
    label: 'Comments',
    type: 'textarea',
    validate: { required: false }
  });
  
  return {
    components: formComponents,
    type: 'default',
    id: `default-form-${task.id}`,
    title: `Form for ${task.name || 'Task'}`
  };
}

async function syncAllTasksFromTasklist(): Promise<void> {
  try {
    const tasklistAccessToken = await getTasklistAccessToken();
    if (!tasklistAccessToken) {
      console.log('Tasklist API not available, skipping task sync');
      return;
    }

    // Get all active tasks from Tasklist API in one call - only CREATED state to avoid completed tasks
    const tasksResponse = await fetchFromCamundaTasklist('/v1/tasks/search', {
      method: 'POST',
      body: JSON.stringify({
        state: 'CREATED',
        pageSize: 1000
      })
    });
    
    const tasklistTasks = Array.isArray(tasksResponse) ? tasksResponse : [];
    console.log(`Syncing ${tasklistTasks.length} tasks from Tasklist API`);
    
    // Get current task IDs from Camunda
    const activeTaskIds = new Set(tasklistTasks.map(t => t.id));
    
    // Remove all tasks that are no longer active in Camunda (including synthetic ones)
    const allTasks = await storage.getTasks();
    for (const existingTask of allTasks) {
      // Remove synthetic tasks or real tasks no longer active in Camunda
      if (existingTask.id.startsWith('task-') || !activeTaskIds.has(existingTask.id)) {
        await storage.deleteTask(existingTask.id);
      }
    }
    
    // Sync each active task from Camunda
    for (const tasklistTask of tasklistTasks) {
      const taskData = {
        id: tasklistTask.id,
        name: tasklistTask.name || 'Unnamed Task',
        assignee: tasklistTask.assignee || null,
        created: new Date(tasklistTask.creationDate),
        due: tasklistTask.dueDate ? new Date(tasklistTask.dueDate) : null,
        followUp: tasklistTask.followUpDate ? new Date(tasklistTask.followUpDate) : null,
        delegationState: null,
        description: tasklistTask.name || `Task from process instance ${tasklistTask.processInstanceKey}`,
        executionId: null,
        owner: null,
        parentTaskId: null,
        priority: tasklistTask.priority || 50,
        processDefinitionId: tasklistTask.processDefinitionKey,
        processInstanceId: tasklistTask.processInstanceKey,
        taskDefinitionKey: tasklistTask.taskDefinitionId,
        caseExecutionId: null,
        caseInstanceId: null,
        caseDefinitionId: null,
        suspended: false,
        formKey: tasklistTask.formKey,
        tenantId: tasklistTask.tenantId,
        state: 'CREATED', // Only active tasks are synced now
        variables: null
      };

      const existingTask = await storage.getTask(tasklistTask.id);
      if (existingTask) {
        await storage.updateTask(tasklistTask.id, taskData);
      } else {
        await storage.createTask(taskData);
      }
    }
  } catch (error) {
    console.error('Failed to sync all tasks from Tasklist API:', error);
  }
}

async function syncTasksForProcessInstance(processInstanceId: string): Promise<void> {
  try {
    // Try to get real tasks from Tasklist API first
    const tasklistAccessToken = await getTasklistAccessToken();
    if (tasklistAccessToken) {
      try {
        // Search for tasks in this process instance using Tasklist API
        const tasksResponse = await fetchFromCamundaTasklist('/v1/tasks/search', {
          method: 'POST',
          body: JSON.stringify({
            processInstanceKey: processInstanceId,
            state: 'CREATED',
            pageSize: 100
          })
        });
        
        const tasklistTasks = Array.isArray(tasksResponse) ? tasksResponse : [];
        
        // Clear existing synthetic tasks for this process instance
        const existingTasks = await storage.getTasksForProcessInstance(processInstanceId);
        for (const existingTask of existingTasks) {
          if (existingTask.id.startsWith('task-')) {
            await storage.deleteTask(existingTask.id);
          }
        }
        
        // Sync each real task to local storage with proper assignment info
        for (const tasklistTask of tasklistTasks) {
          const taskData = {
            id: tasklistTask.id,
            name: tasklistTask.name || 'Unnamed Task',
            assignee: tasklistTask.assignee || null, // Real assignee from Tasklist API
            created: new Date(tasklistTask.creationDate),
            due: tasklistTask.dueDate ? new Date(tasklistTask.dueDate) : null,
            followUp: tasklistTask.followUpDate ? new Date(tasklistTask.followUpDate) : null,
            delegationState: null,
            description: tasklistTask.name || `Task for process instance ${processInstanceId}`,
            executionId: null,
            owner: null,
            parentTaskId: null,
            priority: tasklistTask.priority || 50,
            processDefinitionId: tasklistTask.processDefinitionKey,
            processInstanceId: processInstanceId,
            taskDefinitionKey: tasklistTask.taskDefinitionId,
            caseExecutionId: null,
            caseInstanceId: null,
            caseDefinitionId: null,
            suspended: false,
            formKey: tasklistTask.formKey,
            tenantId: tasklistTask.tenantId,
            state: tasklistTask.taskState === 'CREATED' ? 'CREATED' : 'COMPLETED',
            variables: null
          };

          const existingTask = await storage.getTask(tasklistTask.id);
          if (existingTask) {
            await storage.updateTask(tasklistTask.id, taskData);
          } else {
            await storage.createTask(taskData);
          }
        }
        return; // Successfully synced with Tasklist API
      } catch (tasklistError) {
        console.error(`Failed to sync tasks from Tasklist API for process instance ${processInstanceId}:`, tasklistError);
        // Fall through to demo task creation
      }
    }

    // Fallback: Create a demo task if Tasklist API is not available or fails
    const operateAccessToken = await getOperateAccessToken();
    if (!operateAccessToken) return;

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
        description: `Demo task for process instance ${processInstanceId}`,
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
      const { variables, variableTypes } = req.body;

      // First, try to complete the task in Camunda using correct v2 REST API
      // Get task details to check if it's a USER_TASK (can be completed via API)
      const task = await storage.getTask(taskId);
      if (!task) {
        return res.status(404).json({ message: 'Task not found' });
      }

      // Only try to complete USER_TASK types via REST API
      // JOB_WORKER tasks are handled by external workers, not via user task completion
      let camundaCompletionSuccess = false;
      
      // Check task implementation type from Tasklist API to determine if it's completable via REST API
      try {
        const tasklistAccessToken = await getTasklistAccessToken();
        if (tasklistAccessToken) {
          const taskDetails = await fetchFromCamundaTasklist(`/v1/tasks/${taskId}`, {
            method: 'GET'
          });
          
          console.log(`Task details for ${taskId}:`, JSON.stringify(taskDetails, null, 2));
          
          // Only complete USER_TASK implementation types, not JOB_WORKER
          if (taskDetails.implementation === 'ZEEBE_USER_TASK') {
            const restToken = await getRestApiAccessToken();
            if (restToken) {
              try {
                // Prepare variables with proper type preservation for Camunda v2 API
                const camundaVariables: Record<string, any> = {};
                
                if (variables && typeof variables === 'object') {
                  Object.entries(variables).forEach(([key, value]) => {
                    // Preserve original data types based on the variableTypes information
                    const originalType = variableTypes?.[key];
                    let processedValue = value;
                    
                    // Convert back to proper type for Camunda submission
                    if (originalType && value !== null && value !== undefined && value !== '') {
                      try {
                        switch (originalType) {
                          case 'Boolean':
                            if (typeof value === 'string') {
                              processedValue = value.toLowerCase() === 'true';
                            } else {
                              processedValue = Boolean(value);
                            }
                            break;
                          case 'Integer':
                          case 'Long':
                            processedValue = typeof value === 'string' ? 
                              parseInt(value, 10) : 
                              Number(value);
                            // Validate it's a valid number
                            if (isNaN(processedValue)) {
                              throw new Error(`Invalid number for ${key}`);
                            }
                            break;
                          case 'Double':
                          case 'Float':
                            processedValue = typeof value === 'string' ? 
                              parseFloat(value) : 
                              Number(value);
                            // Validate it's a valid number
                            if (isNaN(processedValue)) {
                              throw new Error(`Invalid decimal for ${key}`);
                            }
                            break;
                          case 'String':
                            processedValue = String(value);
                            break;
                          case 'Json':
                          case 'Object':
                            if (typeof value === 'string') {
                              try {
                                // Validate JSON if it's a string
                                JSON.parse(value);
                                processedValue = value;
                              } catch {
                                // If not valid JSON, treat as string
                                processedValue = value;
                              }
                            } else {
                              processedValue = JSON.stringify(value);
                            }
                            break;
                          case 'Date':
                            // Ensure proper date format for Camunda
                            if (value) {
                              const date = new Date(value);
                              processedValue = date.toISOString().split('T')[0];
                            }
                            break;
                          case 'DateTime':
                            // Ensure proper datetime format for Camunda  
                            if (value) {
                              const date = new Date(value);
                              processedValue = date.toISOString();
                            }
                            break;
                          default:
                            processedValue = value;
                        }
                      } catch (typeError) {
                        console.warn(`Failed to convert variable ${key} to type ${originalType}:`, typeError);
                        processedValue = value; // Keep original if conversion fails
                      }
                    }
                    
                    // Only add non-empty values to avoid Camunda validation issues
                    if (processedValue !== null && processedValue !== undefined && processedValue !== '') {
                      camundaVariables[key] = processedValue;
                    }
                  });
                }

                // Use the correct v2 API endpoint as per Camunda documentation
                await fetchFromCamundaRestAPI(`/v2/user-tasks/${taskId}/completion`, {
                  method: 'POST',
                  body: JSON.stringify({
                    variables: camundaVariables,
                    action: "complete"
                  })
                });
                console.log(`Successfully completed task ${taskId} in Camunda via REST API v2`);
                camundaCompletionSuccess = true;
              } catch (camundaError) {
                console.error('Failed to complete task in Camunda:', camundaError);
                // Continue with local update even if Camunda fails
              }
            }
          } else {
            console.log(`Task ${taskId} is ${taskDetails.implementation} type - not completable via REST API, only updating locally`);
          }
        }
      } catch (taskDetailsError) {
        console.error('Failed to get task details:', taskDetailsError);
        // Continue with local update
      }

      // Update task status locally
      const updatedTask = await storage.updateTask(taskId, { 
        state: 'COMPLETED',
        variables: variables || null 
      });

      // Check if customerName variable exists and update process instance if needed
      if (variables && variables.customerName) {
        const processInstanceId = updatedTask.processInstanceId;
        const processInstance = await storage.getProcessInstance(processInstanceId);
        
        if (processInstance) {
          // Update the process instance variables with customerName
          const existingVariables = processInstance.variables || {};
          await storage.updateProcessInstance(processInstanceId, {
            variables: {
              ...existingVariables,
              customerName: variables.customerName
            }
          });
        }
      }

      // Trigger automatic sync after task completion to refresh data
      // This ensures new tasks appear and completed tasks are removed
      try {
        await syncProcessInstancesFromCamunda();
        console.log('Automatic sync completed after task completion');
      } catch (syncError) {
        console.error('Failed to sync after task completion:', syncError);
        // Don't fail the request if sync fails
      }

      res.json({ success: true, task: updatedTask, synced: true });
    } catch (error) {
      console.error('Error completing task:', error);
      res.status(500).json({ 
        message: 'Failed to complete task',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // Get available process definitions
  app.get("/api/process-definitions", async (req, res) => {
    try {
      const accessToken = await getOperateAccessToken();
      if (!accessToken) {
        return res.status(503).json({ message: 'Camunda Operate API not available' });
      }

      try {
        // Get process definitions from Camunda Operate API
        const response = await fetchFromCamunda('/v1/process-definitions/search', {
          method: 'POST',
          body: JSON.stringify({
            size: 100,
            sort: [{ field: 'bpmnProcessId', order: 'ASC' }]
          })
        });
        
        res.json(response);
      } catch (error) {
        console.error('Failed to fetch process definitions:', error);
        res.status(500).json({ 
          message: 'Failed to fetch process definitions from Camunda',
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    } catch (error) {
      console.error('Error in process definitions endpoint:', error);
      res.status(500).json({ 
        message: 'Internal server error',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // Get task by ID using Tasklist API
  app.get("/api/tasklist/tasks/:taskId", async (req, res) => {
    try {
      const { taskId } = req.params;
      const accessToken = await getTasklistAccessToken();
      if (!accessToken) {
        return res.status(503).json({ message: 'Camunda Tasklist API not available' });
      }

      try {
        // Fetch specific task from Camunda Tasklist API
        const taskResponse = await fetchFromCamundaTasklist(`/v1/tasks/${taskId}`, {
          method: 'GET'
        });
        
        res.json(taskResponse);
      } catch (error) {
        console.error('Failed to fetch Tasklist task by ID:', error);
        res.status(500).json({ 
          message: 'Failed to fetch task from Camunda Tasklist',
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    } catch (error) {
      console.error('Error in Tasklist task by ID endpoint:', error);
      res.status(500).json({ 
        message: 'Internal server error',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // Get all real tasks from Tasklist API
  app.get("/api/tasklist/tasks", async (req, res) => {
    try {
      const accessToken = await getTasklistAccessToken();
      if (!accessToken) {
        return res.status(503).json({ message: 'Camunda Tasklist API not available' });
      }

      try {
        // Fetch tasks from Camunda Tasklist API
        const tasksResponse = await fetchFromCamundaTasklist('/v1/tasks/search', {
          method: 'POST',
          body: JSON.stringify({
            state: "CREATED",
            pageSize: 50
          })
        });
        
        res.json(tasksResponse);
      } catch (error) {
        console.error('Failed to fetch Tasklist tasks:', error);
        res.status(500).json({ 
          message: 'Failed to fetch tasks from Camunda Tasklist',
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    } catch (error) {
      console.error('Error in Tasklist tasks endpoint:', error);
      res.status(500).json({ 
        message: 'Internal server error',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // Get task variables using Tasklist API - FIXED VERSION
  app.get("/api/tasks/:taskId/variables", async (req, res) => {
    try {
      const { taskId } = req.params;
      
      const accessToken = await getTasklistAccessToken();
      if (!accessToken) {
        return res.status(503).json({ message: 'Camunda Tasklist API not available' });
      }

      try {
        // First, get the task details to understand the form context
        const taskResponse = await fetchFromCamundaTasklist(`/v1/tasks/${taskId}`, {
          method: 'GET'
        });

        // Get form schema to determine which variables are actually needed
        let requiredVariables: string[] = [];
        if (taskResponse.formKey) {
          try {
            const formResponse = await fetchFromCamundaTasklist(`/v1/forms/${taskResponse.formKey}?processDefinitionKey=${taskResponse.processDefinitionKey}`, {
              method: 'GET'
            });
            
            // Parse form schema to extract required variable names
            if (formResponse?.schema) {
              let formSchema;
              if (typeof formResponse.schema === 'string') {
                formSchema = JSON.parse(formResponse.schema);
              } else {
                formSchema = formResponse.schema;
              }
              
              // Extract variable names from form components
              if (formSchema.components) {
                requiredVariables = formSchema.components
                  .filter((component: any) => component.key && component.type !== 'text')
                  .map((component: any) => component.key);
              }
            }
          } catch (formError) {
            console.warn(`Could not fetch form schema for task ${taskId}:`, formError);
          }
        }

        // Fetch variables from Camunda Tasklist API for this specific task
        const variablesResponse = await fetchFromCamundaTasklist(`/v1/tasks/${taskId}/variables/search`, {
          method: 'POST',
          body: JSON.stringify({})
        });
        
        // Convert variables array to object with preserved types
        const variables: Record<string, any> = {};
        const variableTypes: Record<string, string> = {};
        
        if (variablesResponse && Array.isArray(variablesResponse)) {
          for (const variable of variablesResponse) {
            if (variable.name) {
              // Only include variables that are either:
              // 1. Required by the form, or
              // 2. All variables if no form schema was found
              if (requiredVariables.length === 0 || requiredVariables.includes(variable.name)) {
                
                // Preserve original data types based on Camunda's type system
                let parsedValue = variable.value;
                const variableType = variable.type || 'String';
                
                try {
                  switch (variableType) {
                    case 'Boolean':
                      if (typeof variable.value === 'string') {
                        parsedValue = variable.value.toLowerCase() === 'true';
                      } else {
                        parsedValue = Boolean(variable.value);
                      }
                      break;
                    case 'Integer':
                    case 'Long':
                      parsedValue = typeof variable.value === 'string' ? 
                        parseInt(variable.value, 10) : 
                        Number(variable.value);
                      break;
                    case 'Double':
                    case 'Float':
                      parsedValue = typeof variable.value === 'string' ? 
                        parseFloat(variable.value) : 
                        Number(variable.value);
                      break;
                    case 'String':
                      parsedValue = String(variable.value);
                      break;
                    case 'Json':
                    case 'Object':
                      if (typeof variable.value === 'string') {
                        try {
                          parsedValue = JSON.parse(variable.value);
                        } catch {
                          parsedValue = variable.value;
                        }
                      } else {
                        parsedValue = variable.value;
                      }
                      break;
                    case 'Date':
                      parsedValue = variable.value ? new Date(variable.value).toISOString().split('T')[0] : '';
                      break;
                    case 'DateTime':
                      parsedValue = variable.value ? new Date(variable.value).toISOString().slice(0, 16) : '';
                      break;
                    default:
                      // Keep original value for unknown types
                      parsedValue = variable.value;
                  }
                } catch (parseError) {
                  console.warn(`Failed to parse variable ${variable.name} of type ${variableType}:`, parseError);
                  parsedValue = variable.value; // Keep original if parsing fails
                }
                
                variables[variable.name] = parsedValue;
                variableTypes[variable.name] = variableType;
              }
            }
          }
        }
        
        res.json({ 
          variables, 
          variableTypes,
          requiredVariables: requiredVariables.length > 0 ? requiredVariables : Object.keys(variables)
        });
        
      } catch (error) {
        console.error('Failed to fetch task variables:', error);
        res.status(500).json({ 
          message: 'Failed to fetch task variables from Camunda',
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    } catch (error) {
      console.error('Error in task variables endpoint:', error);
      res.status(500).json({ 
        message: 'Internal server error',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });

  // Get task form schema using Tasklist API
  app.get("/api/tasks/:taskId/form", async (req, res) => {
    try {
      const { taskId } = req.params;
      
      const accessToken = await getTasklistAccessToken();
      if (!accessToken) {
        return res.status(503).json({ message: 'Camunda Tasklist API not available' });
      }

      try {
        // First get task details to find the form ID
        const taskResponse = await fetchFromCamundaTasklist(`/v1/tasks/${taskId}`, {
          method: 'GET'
        });
        
        console.log(`Task details for ${taskId}:`, JSON.stringify(taskResponse, null, 2));
        
        // Check if task has a form ID
        if (taskResponse.formKey) {
          // Fetch form using the correct Tasklist API endpoint with required processDefinitionKey
          const formResponse = await fetchFromCamundaTasklist(`/v1/forms/${taskResponse.formKey}?processDefinitionKey=${taskResponse.processDefinitionKey}`, {
            method: 'GET'
          });
          
          console.log(`Form schema for task ${taskId} (formKey: ${taskResponse.formKey}):`, JSON.stringify(formResponse, null, 2));
          
          // Parse and normalize the form schema
          let normalizedSchema = formResponse;
          
          // Handle nested JSON schema from Camunda
          if (formResponse?.schema && typeof formResponse.schema === 'string') {
            try {
              const parsedSchema = JSON.parse(formResponse.schema);
              normalizedSchema = {
                ...formResponse,
                schema: parsedSchema,
                components: parsedSchema.components || []
              };
            } catch (parseError) {
              console.error('Failed to parse form schema JSON:', parseError);
            }
          }
          
          // Ensure components exist for frontend processing
          if (!normalizedSchema.components && normalizedSchema.schema?.components) {
            normalizedSchema.components = normalizedSchema.schema.components;
          }
          
          res.json(normalizedSchema);
        } else {
          // No form attached to task, generate a default form
          console.log(`No form attached to task ${taskId}, generating default form`);
          const defaultForm = generateDefaultFormForTask(taskResponse);
          console.log(`Generated default form for task ${taskId}:`, JSON.stringify(defaultForm, null, 2));
          res.json(defaultForm);
        }
      } catch (error) {
        console.error('Failed to fetch task form:', error);
        
        // Try to fetch task details for fallback form generation
        try {
          const taskResponse = await fetchFromCamundaTasklist(`/v1/tasks/${taskId}`, {
            method: 'GET'
          });
          
          const defaultForm = generateDefaultFormForTask(taskResponse);
          console.log(`Generated fallback form for task ${taskId}:`, JSON.stringify(defaultForm, null, 2));
          res.json(defaultForm);
        } catch (taskError) {
          console.error('Failed to fetch task details for fallback:', taskError);
          res.status(500).json({ 
            message: 'Failed to fetch task form from Camunda',
            error: error instanceof Error ? error.message : 'Unknown error'
          });
        }
      }
    } catch (error) {
      console.error('Error in task form endpoint:', error);
      res.status(500).json({ 
        message: 'Internal server error',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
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
      
      // Try to create process instance using Camunda REST API
      const accessToken = await getRestApiAccessToken();
      if (accessToken) {
        try {
          console.log(`Creating process instance for: ${bpmnProcessId}`);
          console.log(`REST API URL: ${CAMUNDA_REST_API_URL}/v2/process-instances`);
          
          const camundaResponse = await fetchFromCamundaRestAPI('/v2/process-instances', {
            method: 'POST',
            body: JSON.stringify({
              processDefinitionId: bpmnProcessId,
              variables: variables || {},
              awaitCompletion: false
            })
          });
          
          processInstanceKey = camundaResponse.processInstanceKey;
          console.log(`Successfully created Camunda process instance: ${processInstanceKey}`);
          
          // Store the process instance locally for faster access
          const processInstanceData = {
            key: processInstanceKey,
            processVersion: camundaResponse.processDefinitionVersion || 1,
            processVersionTag: null,
            bpmnProcessId: camundaResponse.processDefinitionId || bpmnProcessId,
            parentKey: null,
            parentFlowNodeInstanceKey: null,
            startDate: new Date(),
            endDate: null,
            state: 'ACTIVE' as const,
            incident: false,
            processDefinitionKey: camundaResponse.processDefinitionKey || processInstanceKey,
            tenantId: camundaResponse.tenantId || null,
            parentProcessInstanceKey: null,
            variables: camundaResponse.variables || variables || null
          };
          
          await storage.createProcessInstance(processInstanceData);
          
        } catch (camundaError) {
          console.error('Failed to create process instance in Camunda:', camundaError);
          // Fall back to local demo instance
          processInstanceKey = `demo-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
          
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
          
          // Create initial task for demo instance
          const taskId = `task-${processInstanceKey}-review`;
          const taskData = {
            id: taskId,
            name: 'Review Process',
            assignee: null,
            created: new Date(),
            due: new Date(Date.now() + 24 * 60 * 60 * 1000),
            followUp: null,
            delegationState: null,
            description: `Task for process instance ${processInstanceKey}`,
            executionId: null,
            owner: null,
            parentTaskId: null,
            priority: 50,
            processDefinitionId: null,
            processInstanceId: processInstanceKey,
            taskDefinitionKey: 'review-task',
            caseExecutionId: null,
            caseInstanceId: null,
            caseDefinitionId: null,
            suspended: false,
            formKey: null,
            tenantId: null,
            state: 'CREATED' as const,
            variables: null
          };
          
          await storage.createTask(taskData);
        }
      } else {
        // No access token, create demo instance
        processInstanceKey = `demo-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        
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
        
        // Create initial task for demo instance
        const taskId = `task-${processInstanceKey}-review`;
        const taskData = {
          id: taskId,
          name: 'Review Process',
          assignee: null,
          created: new Date(),
          due: new Date(Date.now() + 24 * 60 * 60 * 1000),
          followUp: null,
          delegationState: null,
          description: `Task for process instance ${processInstanceKey}`,
          executionId: null,
          owner: null,
          parentTaskId: null,
          priority: 50,
          processDefinitionId: null,
          processInstanceId: processInstanceKey,
          taskDefinitionKey: 'review-task',
          caseExecutionId: null,
          caseInstanceId: null,
          caseDefinitionId: null,
          suspended: false,
          formKey: null,
          tenantId: null,
          state: 'CREATED' as const,
          variables: null
        };
        
        await storage.createTask(taskData);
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
