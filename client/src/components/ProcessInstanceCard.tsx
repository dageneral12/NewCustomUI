import { ProcessInstance } from "../../../shared/schema";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";
import { Clock, User, AlertTriangle, CheckCircle2, XCircle } from "lucide-react";

interface Task {
  id: string;
  name: string;
  assignee?: string | null;
  due?: Date | null;
  priority?: number;
  state: string;
  description?: string | null;
}

interface ProcessInstanceWithTasks extends ProcessInstance {
  tasks: Task[];
}

interface ProcessInstanceCardProps {
  processInstance: ProcessInstanceWithTasks;
  onTaskClick: (task: Task) => void;
}

export default function ProcessInstanceCard({ processInstance, onTaskClick }: ProcessInstanceCardProps) {
  // Early return if processInstance is not properly loaded
  if (!processInstance) {
    return null;
  }
  const getStatusBadge = (state: string) => {
    switch (state) {
      case 'ACTIVE':
        return <Badge variant="default" className="bg-primary/10 text-primary border-primary/20">Active</Badge>;
      case 'COMPLETED':
        return <Badge variant="default" className="bg-green-500/10 text-green-600 border-green-500/20">Completed</Badge>;
      case 'TERMINATED':
        return <Badge variant="destructive">Terminated</Badge>;
      case 'INCIDENT':
        return <Badge variant="destructive">Incident</Badge>;
      default:
        return <Badge variant="secondary">{state}</Badge>;
    }
  };

  const getPriorityColor = (priority?: number) => {
    if (!priority) return 'text-gray-400';
    if (priority >= 80) return 'text-red-500';
    if (priority >= 60) return 'text-orange-500';
    if (priority >= 40) return 'text-yellow-500';
    return 'text-green-500';
  };

  const isOverdue = (due?: Date | null) => {
    return due && new Date(due) < new Date();
  };

  const tasks = processInstance.tasks || [];
  const overdueTasksCount = tasks.filter(task => isOverdue(task.due)).length;
  const unassignedTasksCount = tasks.filter(task => !task.assignee).length;

  return (
    <Card className="w-full bg-card border-border hover:shadow-lg transition-shadow">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between">
          <div>
            <CardTitle className="text-lg font-semibold text-card-foreground">
              {processInstance.bpmnProcessId.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
            </CardTitle>
            <CardDescription className="text-sm text-muted-foreground mt-1">
              Process Instance: {processInstance.key}
            </CardDescription>
          </div>
          <div className="flex flex-col items-end gap-2">
            {getStatusBadge(processInstance.state)}
            <div className="text-xs text-muted-foreground">
              Started {formatDistanceToNow(new Date(processInstance.startDate))} ago
            </div>
          </div>
        </div>

        {/* Alert indicators */}
        {(overdueTasksCount > 0 || unassignedTasksCount > 0) && (
          <div className="flex gap-2 mt-3">
            {overdueTasksCount > 0 && (
              <div className="flex items-center gap-1 text-red-600 text-xs">
                <AlertTriangle className="h-3 w-3" />
                {overdueTasksCount} overdue task{overdueTasksCount > 1 ? 's' : ''}
              </div>
            )}
            {unassignedTasksCount > 0 && (
              <div className="flex items-center gap-1 text-orange-600 text-xs">
                <User className="h-3 w-3" />
                {unassignedTasksCount} unassigned task{unassignedTasksCount > 1 ? 's' : ''}
              </div>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent className="pt-0">
        <div className="space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Active Tasks</span>
            <span className="font-medium text-card-foreground">{tasks.length}</span>
          </div>

          {tasks.length > 0 ? (
            <div className="space-y-2">
              {tasks.map((task) => (
                <div
                  key={task.id}
                  className="p-3 bg-muted/50 rounded-md border border-border/50 hover:bg-muted/70 transition-colors cursor-pointer"
                  onClick={() => onTaskClick(task)}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-medium text-card-foreground truncate">
                          {task.name}
                        </h4>
                        {task.priority && (
                          <span className={`text-xs font-medium ${getPriorityColor(task.priority)}`}>
                            P{task.priority}
                          </span>
                        )}
                      </div>
                      
                      {task.description && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                          {task.description}
                        </p>
                      )}
                      
                      <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
                        {task.assignee ? (
                          <div className="flex items-center gap-1">
                            <User className="h-3 w-3" />
                            {task.assignee}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 text-orange-600">
                            <User className="h-3 w-3" />
                            Unassigned
                          </div>
                        )}
                        
                        {task.due && (
                          <div className={`flex items-center gap-1 ${isOverdue(task.due) ? 'text-red-600' : ''}`}>
                            <Clock className="h-3 w-3" />
                            {isOverdue(task.due) ? 'Overdue' : `Due ${formatDistanceToNow(new Date(task.due))}`}
                          </div>
                        )}
                      </div>
                    </div>
                    
                    <Button size="sm" variant="ghost" className="h-8 w-16 text-xs">
                      Open
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-4 text-muted-foreground">
              <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
              <p className="text-sm">No active tasks</p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}