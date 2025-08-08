import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatDistanceToNow } from "date-fns";
import { ChevronDown, ChevronRight, Clock, User, AlertTriangle, CheckCircle2, XCircle, Play, Plus } from "lucide-react";

interface Task {
  id: string;
  name: string;
  assignee?: string | null;
  created: string;
  due?: string | null;
  state: string;
  formKey?: string | null;
  priority: number;
  processInstanceId: string;
  description?: string | null;
}

interface ProcessInstance {
  id: string;
  key: string;
  bpmnProcessId: string;
  processName?: string;
  processVersion: number;
  startDate: string;
  endDate?: string | null;
  state: string;
  tasks: Task[];
  variables?: any;
}

interface ProcessGroup {
  processName: string;
  processId: string;
  instances: ProcessInstance[];
}

interface ProcessGroupCardProps {
  processGroup: ProcessGroup;
  onTaskClick: (task: Task) => void;
  onStartNewCase: (processId: string) => void;
}

export default function ProcessGroupCard({ processGroup, onTaskClick, onStartNewCase }: ProcessGroupCardProps) {
  const [isGroupExpanded, setIsGroupExpanded] = useState(false);
  const [expandedInstances, setExpandedInstances] = useState<Set<string>>(new Set());

  const toggleInstanceExpansion = (instanceId: string) => {
    const newExpanded = new Set(expandedInstances);
    if (newExpanded.has(instanceId)) {
      newExpanded.delete(instanceId);
    } else {
      newExpanded.add(instanceId);
    }
    setExpandedInstances(newExpanded);
  };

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

  const getTaskStatusBadge = (state: string) => {
    switch (state) {
      case 'CREATED':
        return <Badge variant="default" className="bg-blue-500/10 text-blue-600 border-blue-500/20">Open</Badge>;
      case 'COMPLETED':
        return <Badge variant="default" className="bg-green-500/10 text-green-600 border-green-500/20">Completed</Badge>;
      case 'CANCELED':
        return <Badge variant="destructive">Canceled</Badge>;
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

  const isOverdue = (due?: string | null) => {
    return due && new Date(due) < new Date();
  };

  const formatProcessName = (processId: string) => {
    return processId
      .split('-')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  const totalTasks = processGroup.instances.reduce((sum, instance) => sum + instance.tasks.length, 0);
  const activeTasks = processGroup.instances.reduce((sum, instance) => 
    sum + instance.tasks.filter(task => task.state === 'CREATED').length, 0);

  return (
    <Card className="overflow-hidden border-l-4 border-l-mg-green-500">
      <Collapsible open={isGroupExpanded} onOpenChange={setIsGroupExpanded}>
        <CollapsibleTrigger asChild>
          <CardHeader className="cursor-pointer hover:bg-gray-50">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-3">
                {isGroupExpanded ? (
                  <ChevronDown className="h-5 w-5 text-gray-500" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-gray-500" />
                )}
                <div>
                  <CardTitle className="text-lg font-semibold text-gray-900">
                    {formatProcessName(processGroup.processId)}
                  </CardTitle>
                  <p className="text-sm text-gray-600 mt-1">
                    {processGroup.instances.length} case{processGroup.instances.length !== 1 ? 's' : ''} • 
                    {' '}{totalTasks} total task{totalTasks !== 1 ? 's' : ''} • 
                    {' '}{activeTasks} active
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <Button
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartNewCase(processGroup.processId);
                  }}
                  className="bg-mg-green-600 hover:bg-mg-green-700 text-white"
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Start new case
                </Button>
                <Badge variant="secondary" className="text-xs">
                  {processGroup.instances.length}
                </Badge>
              </div>
            </div>
          </CardHeader>
        </CollapsibleTrigger>
        
        <CollapsibleContent>
          <CardContent className="pt-0">
            <div className="space-y-4">
              {processGroup.instances.map((instance) => (
                <div key={instance.id} className="border rounded-lg bg-white">
                  <Collapsible 
                    open={expandedInstances.has(instance.id)} 
                    onOpenChange={() => toggleInstanceExpansion(instance.id)}
                  >
                    <CollapsibleTrigger asChild>
                      <div className="p-4 cursor-pointer hover:bg-gray-50 border-b">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-3">
                            {expandedInstances.has(instance.id) ? (
                              <ChevronDown className="h-4 w-4 text-gray-500" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-gray-500" />
                            )}
                            <div>
                              <h4 className="font-medium text-gray-900">
                                {instance.variables?.customerName 
                                  ? `Case name: ${instance.variables.customerName}` 
                                  : `Case No. ${instance.key}`}
                              </h4>
                              <p className="text-sm text-gray-600">
                                Started {formatDistanceToNow(new Date(instance.startDate))} ago • 
                                {' '}{instance.tasks.length} task{instance.tasks.length !== 1 ? 's' : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center space-x-2">
                            {getStatusBadge(instance.state)}
                            <Badge variant="outline" className="text-xs">
                              v{instance.processVersion}
                            </Badge>
                          </div>
                        </div>
                      </div>
                    </CollapsibleTrigger>
                    
                    <CollapsibleContent>
                      <div className="p-4 pt-0">
                        {instance.tasks.length === 0 ? (
                          <div className="text-center py-8 text-gray-500">
                            <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-gray-400" />
                            <p className="text-sm">No tasks found for this instance</p>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <h5 className="font-medium text-sm text-gray-700 uppercase tracking-wide">
                              All Tasks ({instance.tasks.length})
                            </h5>
                            {instance.tasks.map((task) => (
                              <div
                                key={task.id}
                                className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors"
                              >
                                <div className="flex-1">
                                  <div className="flex items-center space-x-2 mb-1">
                                    <h6 className="font-medium text-gray-900">{task.name}</h6>
                                    {getTaskStatusBadge(task.state)}
                                    {isOverdue(task.due) && (
                                      <AlertTriangle className="h-4 w-4 text-red-500" />
                                    )}
                                  </div>
                                  <div className="flex items-center space-x-4 text-sm text-gray-600">
                                    <div className="flex items-center space-x-1">
                                      <User className="h-3 w-3" />
                                      {task.assignee ? (
                                        <span className="text-blue-600 font-medium">{task.assignee}</span>
                                      ) : (
                                        <span className="text-gray-500 italic">Unassigned</span>
                                      )}
                                    </div>
                                    {task.due && (
                                      <div className="flex items-center space-x-1">
                                        <Clock className="h-3 w-3" />
                                        <span className={isOverdue(task.due) ? 'text-red-600 font-medium' : ''}>
                                          Due {formatDistanceToNow(new Date(task.due))} {isOverdue(task.due) ? 'ago' : ''}
                                        </span>
                                      </div>
                                    )}
                                    <div className={`flex items-center space-x-1 ${getPriorityColor(task.priority)}`}>
                                      <span className="text-xs">Priority: {task.priority}</span>
                                    </div>
                                  </div>
                                  {task.description && (
                                    <p className="text-sm text-gray-500 mt-1">{task.description}</p>
                                  )}
                                </div>
                                {task.state === 'CREATED' && task.formKey && (
                                  <Button
                                    size="sm"
                                    onClick={() => onTaskClick(task)}
                                    className="bg-mg-green-600 hover:bg-mg-green-700"
                                  >
                                    Complete
                                  </Button>
                                )}
                                {task.state === 'COMPLETED' && (
                                  <Badge variant="default" className="bg-green-500/10 text-green-600 border-green-500/20">
                                    <CheckCircle2 className="h-3 w-3 mr-1" />
                                    Completed
                                  </Badge>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                </div>
              ))}
            </div>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}