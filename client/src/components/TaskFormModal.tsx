import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { formatDistanceToNow } from "date-fns";
import { Clock, User, AlertTriangle, FileText, Save, X } from "lucide-react";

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

  // Generate sample form fields based on task type
  const getFormFields = () => {
    if (task.formKey?.includes('credit')) {
      return [
        { key: 'customerName', label: 'Customer Name', type: 'text', required: false },
        { key: 'applicantName', label: 'Applicant Name', type: 'text', required: true },
        { key: 'loanAmount', label: 'Loan Amount', type: 'number', required: true },
        { key: 'creditScore', label: 'Credit Score', type: 'number', required: true },
        { key: 'decision', label: 'Decision', type: 'select', options: ['approve', 'reject', 'review'], required: true },
        { key: 'comments', label: 'Comments', type: 'textarea', required: false }
      ];
    } else if (task.formKey?.includes('document')) {
      return [
        { key: 'customerName', label: 'Customer Name', type: 'text', required: false },
        { key: 'documentType', label: 'Document Type', type: 'select', options: ['id', 'address', 'income'], required: true },
        { key: 'verified', label: 'Verification Status', type: 'select', options: ['verified', 'rejected', 'pending'], required: true },
        { key: 'notes', label: 'Verification Notes', type: 'textarea', required: false }
      ];
    } else if (task.formKey?.includes('risk')) {
      return [
        { key: 'riskScore', label: 'Risk Score (1-10)', type: 'number', required: true },
        { key: 'riskCategory', label: 'Risk Category', type: 'select', options: ['low', 'medium', 'high'], required: true },
        { key: 'mitigation', label: 'Risk Mitigation', type: 'textarea', required: false }
      ];
    } else {
      return [
        { key: 'customerName', label: 'Customer Name', type: 'text', required: false },
        { key: 'status', label: 'Status', type: 'select', options: ['completed', 'pending', 'rejected'], required: true },
        { key: 'notes', label: 'Notes', type: 'textarea', required: false }
      ];
    }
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

          {/* Task Form */}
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
        </div>
      </DialogContent>
    </Dialog>
  );
}