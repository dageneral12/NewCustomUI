import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const processInstances = pgTable("process_instances", {
  id: varchar("id").primaryKey(),
  key: varchar("key").notNull().unique(),
  processVersion: integer("process_version").notNull(),
  processVersionTag: text("process_version_tag"),
  bpmnProcessId: text("bpmn_process_id").notNull(),
  processName: text("process_name"), // Add process name field
  parentKey: varchar("parent_key"),
  parentFlowNodeInstanceKey: varchar("parent_flow_node_instance_key"),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date"),
  state: text("state").notNull(),
  incident: boolean("incident").default(false),
  processDefinitionKey: varchar("process_definition_key").notNull(),
  tenantId: text("tenant_id"),
  parentProcessInstanceKey: varchar("parent_process_instance_key"),
  variables: jsonb("variables"),
  createdAt: timestamp("created_at").default(sql`now()`),
  updatedAt: timestamp("updated_at").default(sql`now()`)
});

export const tasks = pgTable("tasks", {
  id: varchar("id").primaryKey(),
  name: text("name").notNull(),
  assignee: text("assignee"),
  created: timestamp("created").notNull(),
  due: timestamp("due"),
  followUp: timestamp("follow_up"),
  delegationState: text("delegation_state"),
  description: text("description"),
  executionId: varchar("execution_id"),
  owner: text("owner"),
  parentTaskId: varchar("parent_task_id"),
  priority: integer("priority").default(50),
  processDefinitionId: varchar("process_definition_id"),
  processInstanceId: varchar("process_instance_id").notNull(),
  taskDefinitionKey: text("task_definition_key"),
  caseExecutionId: varchar("case_execution_id"),
  caseInstanceId: varchar("case_instance_id"),
  caseDefinitionId: varchar("case_definition_id"),
  suspended: boolean("suspended").default(false),
  formKey: text("form_key"),
  tenantId: text("tenant_id"),
  state: text("state").notNull().default('CREATED'),
  variables: jsonb("variables"),
  createdAt: timestamp("created_at").default(sql`now()`),
  updatedAt: timestamp("updated_at").default(sql`now()`)
});

export const forms = pgTable("forms", {
  id: varchar("id").primaryKey(),
  formKey: text("form_key").notNull(),
  processDefinitionId: varchar("process_definition_id"),
  processInstanceId: varchar("process_instance_id"),
  taskId: varchar("task_id"),
  schema: jsonb("schema").notNull(),
  data: jsonb("data"),
  createdAt: timestamp("created_at").default(sql`now()`),
  updatedAt: timestamp("updated_at").default(sql`now()`)
});

export const insertProcessInstanceSchema = createInsertSchema(processInstances).omit({
  id: true,
  createdAt: true,
  updatedAt: true
});

export const insertTaskSchema = createInsertSchema(tasks).omit({
  id: true,
  createdAt: true,
  updatedAt: true
});

export const insertFormSchema = createInsertSchema(forms).omit({
  id: true,
  createdAt: true,
  updatedAt: true
});

export const processInstanceSearchSchema = z.object({
  filter: z.object({
    key: z.string().optional(),
    processVersion: z.number().optional(),
    processVersionTag: z.string().optional(),
    bpmnProcessId: z.string().optional(),
    parentKey: z.string().optional(),
    parentFlowNodeInstanceKey: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    state: z.enum(['ACTIVE', 'COMPLETED', 'CANCELED']).optional(),
    incident: z.boolean().optional(),
    processDefinitionKey: z.string().optional(),
    tenantId: z.string().optional(),
    parentProcessInstanceKey: z.string().optional()
  }).optional(),
  size: z.number().optional().default(50),
  searchAfter: z.array(z.any()).optional(),
  sort: z.array(z.object({
    field: z.string(),
    order: z.enum(['ASC', 'DESC'])
  })).optional()
});

export const taskCompletionSchema = z.object({
  variables: z.record(z.object({
    value: z.any(),
    type: z.string().optional()
  })).optional(),
  withVariablesInReturn: z.boolean().optional().default(false)
});

export type ProcessInstance = typeof processInstances.$inferSelect;
export type InsertProcessInstance = z.infer<typeof insertProcessInstanceSchema>;
export type Task = typeof tasks.$inferSelect;
export type InsertTask = z.infer<typeof insertTaskSchema>;
export type Form = typeof forms.$inferSelect;
export type InsertForm = z.infer<typeof insertFormSchema>;
export type ProcessInstanceSearch = z.infer<typeof processInstanceSearchSchema>;
export type TaskCompletion = z.infer<typeof taskCompletionSchema>;
