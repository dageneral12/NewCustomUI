import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { formatDistanceToNow } from "date-fns";
import { Clock, User, AlertTriangle, FileText, Save, X, Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";

interface Task {
  id: string;
  name: string;
  assignee?: string | null;
  due?: string | null;
  priority?: number;
  state: string;
  description?: string | null;
  formKey?: string | null;
  processInstanceId: string;
  created: string;
}

interface TaskFormModalProps {
  task: Task | null;
  isOpen: boolean;
  onClose: () => void;
  onComplete: (taskId: string, formData: Record<string, any>) => void;
}

export default function TaskFormModal({ task, isOpen, onClose, onComplete }: TaskFormModalProps) {
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Fetch task variables using Tasklist API
  const { data: variablesData, isLoading: variablesLoading } = useQuery({
    queryKey: ['/api/tasks', task?.id, 'variables'],
    enabled: !!task && isOpen,
  });

  // Fetch task form schema using Tasklist API
  const { data: formSchemaData, isLoading: formLoading } = useQuery({
    queryKey: ['/api/tasks', task?.id, 'form'],
    enabled: !!task && isOpen,
  });

  interface ProcessVariablesResponse {
    variables: Record<string, any>;
  }

  const processVariables = (variablesData as ProcessVariablesResponse)?.variables || {};
  const formSchema = formSchemaData || null;

  // Initialize form data with process variables when they load
  useEffect(() => {
    if (processVariables && Object.keys(processVariables).length > 0) {
      setFormData(prev => ({ ...prev, ...processVariables }));
    }
  }, [processVariables]);

  // Reset form when task changes or modal closes
  useEffect(() => {
    if (!isOpen) {
      setFormData({});
    }
  }, [isOpen, task]);

  if (!task) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    
    try {
      await onComplete(task.id, formData);
      setFormData({});
      onClose();
    } catch (error) {
      console.error('Failed to complete task:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInputChange = (key: string, value: any) => {
    setFormData(prev => ({ ...prev, [key]: value }));
  };

  const getPriorityColor = (priority?: number) => {
    if (!priority) return 'text-gray-400';
    if (priority >= 80) return 'text-red-500';
    if (priority >= 60) return 'text-orange-500';
    if (priority >= 40) return 'text-yellow-500';
    return 'text-green-500';
  };

  const isOverdue = task.due && new Date(task.due) < new Date();

  // Generate form fields based on Camunda form schema or process variables
  const getFormFields = () => {
    const fields = [];
    
    // If we have a Camunda form schema, use it
    if (formSchema) {
      // Handle real Camunda form schema (which has schema as JSON string) and our generated default forms
      let components = [];
      
      if (formSchema.schema && typeof formSchema.schema === 'string') {
        // Parse the nested JSON schema from Camunda
        try {
          const parsedSchema = JSON.parse(formSchema.schema);
          components = parsedSchema.components || [];
          console.log('Parsed Camunda form schema:', parsedSchema);
        } catch (e) {
          console.error('Failed to parse form schema:', e);
          components = [];
        }
      } else {
        // Use direct components for our generated forms
        components = formSchema.components || formSchema.formFields || [];
      }
      
      components.forEach((component: any) => {
        // Skip non-input components like text headers
        if (component.type === 'text' && !component.key) {
          return;
        }
        
        // Only process components that have a key (actual form fields)
        if (!component.key) {
          return;
        }
        
        const field: any = {
          key: component.key,
          label: component.label || component.key,
          type: component.type || 'text',
          required: component.validate?.required || component.required || false
        };
        
        // Handle different component types and their options
        switch (component.type) {
          case 'select':
          case 'dropdown':
          case 'radio':
            // Handle multiple formats for options
            if (component.values) {
              field.options = component.values.map((v: any) => {
                if (typeof v === 'string') return v;
                return v.value || v.label || v.id || v;
              });
            } else if (component.options) {
              field.options = component.options.map((o: any) => {
                if (typeof o === 'string') return o;
                return o.value || o.label || o.id || o;
              });
            } else if (component.data?.values) {
              field.options = component.data.values.map((v: any) => {
                if (typeof v === 'string') return v;
                return v.value || v.label || v.id || v;
              });
            } else {
              field.options = [];
            }
            field.type = 'select';
            break;
          case 'checkbox':
            field.type = 'checkbox';
            break;
          case 'textfield':
          case 'text':
          case 'string':
            field.type = 'text';
            break;
          case 'number':
          case 'integer':
            field.type = 'number';
            break;
          case 'textarea':
          case 'textArea':
            field.type = 'textarea';
            break;
          case 'boolean':
            field.type = 'select';
            field.options = ['true', 'false'];
            break;
          case 'datetime':
            if (component.subtype === 'date') {
              field.type = 'date';
              field.label = component.dateLabel || field.label;
            } else {
              field.type = 'datetime-local';
            }
            break;
          default:
            field.type = 'text';
        }
        
        fields.push(field);
      });
      
      // If we got fields from the schema, return them
      if (fields.length > 0) {
        return fields;
      }
    }
    
    // Fallback: Generate fields based on existing process variables
    Object.keys(processVariables).forEach(varName => {
      const value = processVariables[varName];
      let fieldType = 'text';
      
      // Determine field type based on variable value
      if (typeof value === 'number') {
        fieldType = 'number';
      } else if (typeof value === 'boolean') {
        fieldType = 'select';
      }
      
      fields.push({
        key: varName,
        label: varName.charAt(0).toUpperCase() + varName.slice(1).replace(/([A-Z])/g, ' $1'),
        type: fieldType,
        required: false,
        options: fieldType === 'select' && typeof value === 'boolean' ? ['true', 'false'] : undefined
      });
    });
    
    // Add common field if no variables exist
    if (fields.length === 0) {
      fields.push({ key: 'customerName', label: 'Customer Name', type: 'text', required: false });
    }
    
    // Always add a general status/decision field if not already present
    if (!fields.some(f => f.key === 'status' || f.key === 'decision')) {
      fields.push({ key: 'status', label: 'Status', type: 'select', options: ['completed', 'pending', 'rejected'], required: true });
    }
    
    // Add comments field
    fields.push({ key: 'comments', label: 'Comments', type: 'textarea', required: false });
    
    return fields;
  };

  const formFields = getFormFields();

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            {task.name}
          </DialogTitle>
          <DialogDescription>
            Complete this task to move the process forward
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Task Information */}
          <div className="space-y-4">
            <div className="flex items-center gap-4 text-sm">
              <div className="flex items-center gap-1">
                <User className="h-4 w-4" />
                <span className="text-muted-foreground">Assignee:</span>
                <span className="font-medium">{task.assignee || 'Unassigned'}</span>
              </div>
              
              {task.priority && (
                <div className="flex items-center gap-1">
                  <span className="text-muted-foreground">Priority:</span>
                  <span className={`font-medium ${getPriorityColor(task.priority)}`}>
                    P{task.priority}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-4 text-sm">
              <div className="flex items-center gap-1">
                <Clock className="h-4 w-4" />
                <span className="text-muted-foreground">Created:</span>
                <span>{formatDistanceToNow(new Date(task.created))} ago</span>
              </div>
              
              {task.due && (
                <div className={`flex items-center gap-1 ${isOverdue ? 'text-red-600' : ''}`}>
                  <Clock className="h-4 w-4" />
                  <span className="text-muted-foreground">Due:</span>
                  <span className="font-medium">
                    {isOverdue ? 'Overdue' : `Due ${formatDistanceToNow(new Date(task.due))}`}
                  </span>
                  {isOverdue && <AlertTriangle className="h-4 w-4 text-red-600" />}
                </div>
              )}
            </div>

            {task.description && (
              <div className="p-3 bg-muted/50 rounded-md border">
                <p className="text-sm text-muted-foreground">{task.description}</p>
              </div>
            )}
          </div>

          <Separator />

          {/* Process Variables Display */}
          {Object.keys(processVariables).length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-muted-foreground">Current Process Variables:</h4>
              <div className="grid grid-cols-2 gap-2 p-3 bg-muted/30 rounded-md border text-xs">
                {Object.entries(processVariables).map(([key, value]) => (
                  <div key={key} className="flex flex-col">
                    <span className="font-medium text-muted-foreground">{key}:</span>
                    <span className="font-mono">{JSON.stringify(value)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Task Form */}
          {variablesLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin mr-2" />
              <span className="text-sm text-muted-foreground">Loading process variables...</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4">
              {formFields.map((field) => (
                <div key={field.key} className="space-y-2">
                  <Label htmlFor={field.key} className="text-sm font-medium">
                    {field.label}
                    {field.required && <span className="text-red-500 ml-1">*</span>}
                  </Label>
                  
                  {field.type === 'text' && (
                    <Input
                      id={field.key}
                      type="text"
                      value={formData[field.key] || ''}
                      onChange={(e) => handleInputChange(field.key, e.target.value)}
                      required={field.required}
                      placeholder={`Enter ${field.label.toLowerCase()}`}
                    />
                  )}
                  
                  {field.type === 'number' && (
                    <Input
                      id={field.key}
                      type="number"
                      value={formData[field.key] || ''}
                      onChange={(e) => handleInputChange(field.key, parseFloat(e.target.value) || '')}
                      required={field.required}
                      placeholder={`Enter ${field.label.toLowerCase()}`}
                    />
                  )}
                  
                  {field.type === 'textarea' && (
                    <Textarea
                      id={field.key}
                      value={formData[field.key] || ''}
                      onChange={(e) => handleInputChange(field.key, e.target.value)}
                      required={field.required}
                      placeholder={`Enter ${field.label.toLowerCase()}`}
                      rows={3}
                    />
                  )}
                  
                  {(field.type === 'date' || field.type === 'datetime-local') && (
                    <Input
                      id={field.key}
                      type={field.type}
                      value={formData[field.key] || ''}
                      onChange={(e) => handleInputChange(field.key, e.target.value)}
                      required={field.required}
                    />
                  )}
                  
                  {field.type === 'select' && field.options && (
                    <Select
                      value={formData[field.key] || ''}
                      onValueChange={(value) => handleInputChange(field.key, value)}
                      required={field.required}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={`Select ${field.label.toLowerCase()}`} />
                      </SelectTrigger>
                      <SelectContent>
                        {field.options.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option.charAt(0).toUpperCase() + option.slice(1)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              ))}
            </div>

            <Separator />

            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={isSubmitting}
              >
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="bg-primary hover:bg-primary/90"
              >
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting ? 'Completing...' : 'Complete Task'}
              </Button>
            </div>
          </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}