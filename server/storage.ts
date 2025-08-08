import { type ProcessInstance, type InsertProcessInstance, type Task, type InsertTask, type Form, type InsertForm } from "@shared/schema";
import { randomUUID } from "crypto";

export interface IStorage {
  // Process Instance operations
  getProcessInstance(key: string): Promise<ProcessInstance | undefined>;
  getProcessInstances(filter?: any): Promise<ProcessInstance[]>;
  createProcessInstance(processInstance: InsertProcessInstance): Promise<ProcessInstance>;
  updateProcessInstance(key: string, updates: Partial<ProcessInstance>): Promise<ProcessInstance>;
  deleteProcessInstance(key: string): Promise<boolean>;
  
  // Task operations
  getTask(id: string): Promise<Task | undefined>;
  getTasks(): Promise<Task[]>;
  getTasksForProcessInstance(processInstanceId: string): Promise<Task[]>;
  createTask(task: InsertTask): Promise<Task>;
  updateTask(id: string, updates: Partial<Task>): Promise<Task>;
  deleteTask(id: string): Promise<boolean>;
  
  // Form operations
  getForm(id: string): Promise<Form | undefined>;
  getFormByKey(formKey: string): Promise<Form | undefined>;
  createForm(form: InsertForm): Promise<Form>;
  updateForm(id: string, updates: Partial<Form>): Promise<Form>;
  
  // Stats
  getStats(): Promise<{
    activeCases: number;
    pendingTasks: number;
    myTasks: number;
    overdueTasks: number;
  }>;
}

export class MemStorage implements IStorage {
  private processInstances: Map<string, ProcessInstance>;
  private tasks: Map<string, Task>;
  private forms: Map<string, Form>;

  constructor() {
    this.processInstances = new Map();
    this.tasks = new Map();
    this.forms = new Map();
    
    // Add sample data for demonstration
    this.initializeSampleData();
  }

  private async initializeSampleData() {
    // Sample process instances
    const sampleInstances = [
      {
        key: "2251799813699213",
        processVersion: 1,
        processVersionTag: null,
        bpmnProcessId: "loan-approval-process",
        parentKey: null,
        parentFlowNodeInstanceKey: null,
        startDate: new Date(Date.now() - 86400000), // 1 day ago
        endDate: null,
        state: "ACTIVE" as const,
        incident: false,
        processDefinitionKey: "2251799813695996",
        tenantId: null,
        parentProcessInstanceKey: null,
        variables: null
      },
      {
        key: "2251799813699214",
        processVersion: 2,
        processVersionTag: null,
        bpmnProcessId: "customer-onboarding",
        parentKey: null,
        parentFlowNodeInstanceKey: null,
        startDate: new Date(Date.now() - 43200000), // 12 hours ago
        endDate: null,
        state: "ACTIVE" as const,
        incident: false,
        processDefinitionKey: "2251799813695997",
        tenantId: null,
        parentProcessInstanceKey: null,
        variables: null
      },
      {
        key: "2251799813699215",
        processVersion: 1,
        processVersionTag: null,
        bpmnProcessId: "investment-review",
        parentKey: null,
        parentFlowNodeInstanceKey: null,
        startDate: new Date(Date.now() - 21600000), // 6 hours ago
        endDate: null,
        state: "ACTIVE" as const,
        incident: false,
        processDefinitionKey: "2251799813695998",
        tenantId: null,
        parentProcessInstanceKey: null,  
        variables: { customerName: "John Smith" }
      }
    ];

    // Sample tasks
    const sampleTasks = [
      {
        id: "task-1",
        name: "Review Credit Application",
        assignee: "john.doe",
        created: new Date(Date.now() - 3600000), // 1 hour ago
        due: new Date(Date.now() + 86400000), // Due tomorrow
        followUp: null,
        delegationState: null,
        description: "Review and approve credit application for loan amount $50,000",
        executionId: "exec-1",
        owner: null,
        parentTaskId: null,
        priority: 75,
        processDefinitionId: "2251799813695996",
        processInstanceId: "2251799813699213",
        taskDefinitionKey: "review-credit",
        caseExecutionId: null,
        caseInstanceId: null,
        caseDefinitionId: null,
        suspended: false,
        formKey: "credit-review-form",
        tenantId: null,
        state: "CREATED",
        variables: null
      },
      {
        id: "task-2",
        name: "Verify Customer Documents",
        assignee: null,
        created: new Date(Date.now() - 1800000), // 30 minutes ago
        due: new Date(Date.now() + 172800000), // Due in 2 days
        followUp: null,
        delegationState: null,
        description: "Verify customer identity documents and address proof",
        executionId: "exec-2",
        owner: null,
        parentTaskId: null,
        priority: 50,
        processDefinitionId: "2251799813695997",
        processInstanceId: "2251799813699214",
        taskDefinitionKey: "verify-documents",
        caseExecutionId: null,
        caseInstanceId: null,
        caseDefinitionId: null,
        suspended: false,
        formKey: "document-verification-form",
        tenantId: null,
        state: "CREATED",
        variables: null
      },
      {
        id: "task-3",
        name: "Risk Assessment",
        assignee: "jane.smith",
        created: new Date(Date.now() - 900000), // 15 minutes ago
        due: new Date(Date.now() - 3600000), // Overdue by 1 hour
        followUp: null,
        delegationState: null,
        description: "Conduct risk assessment for investment portfolio",
        executionId: "exec-3",
        owner: null,
        parentTaskId: null,
        priority: 90,
        processDefinitionId: "2251799813695998",
        processInstanceId: "2251799813699215",
        taskDefinitionKey: "risk-assessment",
        caseExecutionId: null,
        caseInstanceId: null,
        caseDefinitionId: null,
        suspended: false,
        formKey: "risk-assessment-form",
        tenantId: null,
        state: "CREATED",
        variables: null
      },
      {
        id: "task-4",
        name: "Approve Loan Terms",
        assignee: null,
        created: new Date(Date.now() - 600000), // 10 minutes ago
        due: new Date(Date.now() + 259200000), // Due in 3 days
        followUp: null,
        delegationState: null,
        description: "Review and approve final loan terms and conditions",
        executionId: "exec-4",
        owner: null,
        parentTaskId: null,
        priority: 60,
        processDefinitionId: "2251799813695996",
        processInstanceId: "2251799813699213",
        taskDefinitionKey: "approve-terms",
        caseExecutionId: null,
        caseInstanceId: null,
        caseDefinitionId: null,
        suspended: false,
        formKey: "loan-approval-form",
        tenantId: null,
        state: "CREATED",
        variables: null
      }
    ];

    // Create sample data
    for (const instance of sampleInstances) {
      await this.createProcessInstance(instance);
    }

    for (const task of sampleTasks) {
      await this.createTask(task);
    }
  }

  async getProcessInstance(key: string): Promise<ProcessInstance | undefined> {
    return Array.from(this.processInstances.values()).find(pi => pi.key === key);
  }

  async getProcessInstances(filter?: any): Promise<ProcessInstance[]> {
    let instances = Array.from(this.processInstances.values());
    
    if (filter?.state) {
      instances = instances.filter(pi => pi.state === filter.state);
    }
    
    if (filter?.bpmnProcessId) {
      instances = instances.filter(pi => pi.bpmnProcessId === filter.bpmnProcessId);
    }
    
    return instances.sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
  }

  async createProcessInstance(insertProcessInstance: InsertProcessInstance): Promise<ProcessInstance> {
    const id = randomUUID();
    const now = new Date();
    const processInstance: ProcessInstance = {
      ...insertProcessInstance,
      id,
      createdAt: now,
      updatedAt: now,
      processVersionTag: insertProcessInstance.processVersionTag ?? null,
      parentKey: insertProcessInstance.parentKey ?? null,
      parentFlowNodeInstanceKey: insertProcessInstance.parentFlowNodeInstanceKey ?? null,
      endDate: insertProcessInstance.endDate ?? null,
      tenantId: insertProcessInstance.tenantId ?? null,
      parentProcessInstanceKey: insertProcessInstance.parentProcessInstanceKey ?? null,
      variables: insertProcessInstance.variables ?? null
    };
    this.processInstances.set(id, processInstance);
    return processInstance;
  }

  async updateProcessInstance(key: string, updates: Partial<ProcessInstance>): Promise<ProcessInstance> {
    const existing = await this.getProcessInstance(key);
    if (!existing) {
      throw new Error(`Process instance with key ${key} not found`);
    }
    
    const updated: ProcessInstance = {
      ...existing,
      ...updates,
      updatedAt: new Date()
    };
    this.processInstances.set(existing.id, updated);
    return updated;
  }

  async deleteProcessInstance(key: string): Promise<boolean> {
    const existing = await this.getProcessInstance(key);
    if (!existing) {
      return false;
    }
    
    this.processInstances.delete(existing.id);
    return true;
  }

  async getTask(id: string): Promise<Task | undefined> {
    return this.tasks.get(id);
  }

  async getTasks(): Promise<Task[]> {
    return Array.from(this.tasks.values());
  }

  async getTasksForProcessInstance(processInstanceId: string): Promise<Task[]> {
    return Array.from(this.tasks.values())
      .filter(task => task.processInstanceId === processInstanceId)
      .sort((a, b) => new Date(a.created).getTime() - new Date(b.created).getTime());
  }

  async createTask(insertTask: InsertTask): Promise<Task> {
    const id = insertTask.id || randomUUID();
    const now = new Date();
    const task: Task = {
      ...insertTask,
      id,
      createdAt: now,
      updatedAt: now,
      state: insertTask.state || 'CREATED',
      assignee: insertTask.assignee ?? null,
      due: insertTask.due ?? null,
      followUp: insertTask.followUp ?? null,
      delegationState: insertTask.delegationState ?? null,
      description: insertTask.description ?? null,
      executionId: insertTask.executionId ?? null,
      owner: insertTask.owner ?? null,
      parentTaskId: insertTask.parentTaskId ?? null,
      processDefinitionId: insertTask.processDefinitionId ?? null,
      taskDefinitionKey: insertTask.taskDefinitionKey ?? null,
      caseExecutionId: insertTask.caseExecutionId ?? null,
      caseInstanceId: insertTask.caseInstanceId ?? null,
      caseDefinitionId: insertTask.caseDefinitionId ?? null,
      formKey: insertTask.formKey ?? null,
      tenantId: insertTask.tenantId ?? null,
      variables: insertTask.variables ?? null
    };
    this.tasks.set(id, task);
    return task;
  }

  async updateTask(id: string, updates: Partial<Task>): Promise<Task> {
    const existing = this.tasks.get(id);
    if (!existing) {
      throw new Error(`Task with id ${id} not found`);
    }
    
    const updated: Task = {
      ...existing,
      ...updates,
      updatedAt: new Date()
    };
    this.tasks.set(id, updated);
    return updated;
  }

  async deleteTask(id: string): Promise<boolean> {
    return this.tasks.delete(id);
  }

  async getForm(id: string): Promise<Form | undefined> {
    return this.forms.get(id);
  }

  async getFormByKey(formKey: string): Promise<Form | undefined> {
    return Array.from(this.forms.values()).find(form => form.formKey === formKey);
  }

  async createForm(insertForm: InsertForm): Promise<Form> {
    const id = randomUUID();
    const now = new Date();
    const form: Form = {
      ...insertForm,
      id,
      createdAt: now,
      updatedAt: now,
      data: insertForm.data ?? null,
      processDefinitionId: insertForm.processDefinitionId ?? null,
      processInstanceId: insertForm.processInstanceId ?? null,
      taskId: insertForm.taskId ?? null
    };
    this.forms.set(id, form);
    return form;
  }

  async updateForm(id: string, updates: Partial<Form>): Promise<Form> {
    const existing = this.forms.get(id);
    if (!existing) {
      throw new Error(`Form with id ${id} not found`);
    }
    
    const updated: Form = {
      ...existing,
      ...updates,
      updatedAt: new Date()
    };
    this.forms.set(id, updated);
    return updated;
  }

  async getStats(): Promise<{
    activeCases: number;
    pendingTasks: number;
    myTasks: number;
    overdueTasks: number;
  }> {
    const activeCases = Array.from(this.processInstances.values()).filter(pi => pi.state === 'ACTIVE').length;
    const allTasks = Array.from(this.tasks.values()).filter(task => task.state === 'CREATED');
    const pendingTasks = allTasks.length;
    const myTasks = allTasks.filter(task => task.assignee === 'current-user').length; // TODO: Use actual user context
    const now = new Date();
    const overdueTasks = allTasks.filter(task => task.due && new Date(task.due) < now).length;
    
    return {
      activeCases,
      pendingTasks,
      myTasks,
      overdueTasks
    };
  }
}

export const storage = new MemStorage();
