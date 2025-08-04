export interface CamundaConfig {
  operateUrl: string;
  apiToken?: string;
}

export interface ProcessInstanceFilter {
  key?: string;
  processVersion?: number;
  processVersionTag?: string;
  bpmnProcessId?: string;
  parentKey?: string;
  parentFlowNodeInstanceKey?: string;
  startDate?: string;
  endDate?: string;
  state?: 'ACTIVE' | 'COMPLETED' | 'CANCELED';
  incident?: boolean;
  processDefinitionKey?: string;
  tenantId?: string;
  parentProcessInstanceKey?: string;
}

export interface ProcessInstanceSearchRequest {
  filter?: ProcessInstanceFilter;
  size?: number;
  searchAfter?: any[];
  sort?: Array<{
    field: string;
    order: 'ASC' | 'DESC';
  }>;
}

export interface ProcessInstanceResponse {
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

export interface TaskResponse {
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

export interface SearchResult<T> {
  items: T[];
  total: number;
  sortValues?: any[];
}

export interface TaskCompletionRequest {
  variables?: Record<string, {
    value: any;
    type?: string;
  }>;
  withVariablesInReturn?: boolean;
}

/**
 * Camunda Operate API Client
 * Provides methods to interact with Camunda Operate REST API
 */
export class CamundaOperateClient {
  private config: CamundaConfig;

  constructor(config: CamundaConfig) {
    this.config = config;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.config.operateUrl}${endpoint}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {})
    };

    if (this.config.apiToken) {
      headers['Authorization'] = `Bearer ${this.config.apiToken}`;
    }

    const response = await fetch(url, {
      ...options,
      headers
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Camunda API error (${response.status}): ${errorText}`);
    }

    return await response.json();
  }

  /**
   * Search for process instances
   */
  async searchProcessInstances(request: ProcessInstanceSearchRequest): Promise<SearchResult<ProcessInstanceResponse>> {
    return this.request<SearchResult<ProcessInstanceResponse>>('/v1/process-instances/search', {
      method: 'POST',
      body: JSON.stringify(request)
    });
  }

  /**
   * Get a specific process instance by key
   */
  async getProcessInstance(key: string): Promise<ProcessInstanceResponse> {
    return this.request<ProcessInstanceResponse>(`/v1/process-instances/${key}`);
  }

  /**
   * Search for tasks (Note: This might not be available in all Camunda setups)
   */
  async searchTasks(filter: any): Promise<SearchResult<TaskResponse>> {
    return this.request<SearchResult<TaskResponse>>('/v1/tasks/search', {
      method: 'POST',
      body: JSON.stringify({ filter })
    });
  }

  /**
   * Complete a task
   */
  async completeTask(taskId: string, completion: TaskCompletionRequest): Promise<any> {
    return this.request(`/v1/tasks/${taskId}/complete`, {
      method: 'POST',
      body: JSON.stringify(completion)
    });
  }

  /**
   * Get process instance variables
   */
  async getProcessInstanceVariables(processInstanceKey: string): Promise<any> {
    return this.request(`/v1/process-instances/${processInstanceKey}/variables`);
  }

  /**
   * Get incidents for a process instance
   */
  async getIncidents(processInstanceKey?: string): Promise<any> {
    const endpoint = processInstanceKey 
      ? `/v1/incidents/search`
      : '/v1/incidents/search';
    
    const filter = processInstanceKey 
      ? { processInstanceKey }
      : {};

    return this.request(endpoint, {
      method: 'POST',
      body: JSON.stringify({ filter })
    });
  }
}

/**
 * Create a Camunda client instance from environment variables
 */
export function createCamundaClient(): CamundaOperateClient {
  const operateUrl = import.meta.env.VITE_CAMUNDA_OPERATE_URL || 
                    import.meta.env.VITE_OPERATE_URL || 
                    'http://localhost:8080';
  
  const apiToken = import.meta.env.VITE_CAMUNDA_API_TOKEN || 
                   import.meta.env.VITE_API_TOKEN ||
                   import.meta.env.VITE_OPERATE_TOKEN;

  return new CamundaOperateClient({
    operateUrl,
    apiToken
  });
}

/**
 * Default client instance
 */
export const camundaClient = createCamundaClient();
