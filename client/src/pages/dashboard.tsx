import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import ProcessGroupCard from "../components/ProcessGroupCard";
import TaskFormModal from "../components/TaskFormModal";
import { Bell, Search, RefreshCw, User, Play, Clock, AlertTriangle } from "lucide-react";

interface Stats {
  activeCases: number;
  pendingTasks: number;
  myTasks: number;
  overdueTasks: number;
}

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
}

interface ProcessGroup {
  processName: string;
  processId: string;
  instances: ProcessInstance[];
}

export default function Dashboard() {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [processTypeFilter, setProcessTypeFilter] = useState("");
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const { toast } = useToast();

  // Fetch stats (no auto-refresh, user can manually refresh)
  const { data: stats, isLoading: statsLoading } = useQuery<Stats>({
    queryKey: ['/api/stats'],
  });

  // Fetch process instances (no auto-refresh, user can manually refresh)
  const { 
    data: processInstances, 
    isLoading: instancesLoading, 
    error: instancesError 
  } = useQuery<ProcessInstance[]>({
    queryKey: ['/api/process-instances'],
  });

  const handleRefresh = async () => {
    try {
      // Call the manual refresh endpoint
      const response = await fetch('/api/process-instances/refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error('Failed to refresh data');
      }

      // Invalidate and refetch the cache
      await queryClient.invalidateQueries({ queryKey: ['/api/process-instances'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/stats'] });

      toast({
        title: "Data refreshed",
        description: "Process instances have been updated from Camunda.",
      });
    } catch (error) {
      console.error('Error refreshing data:', error);
      toast({
        title: "Refresh failed", 
        description: "Unable to refresh data from Camunda. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleTaskComplete = async (taskId: string, variables: Record<string, any>) => {
    try {
      // Transform variables to Camunda's expected format
      const formattedVariables: Record<string, {value: any, type?: string}> = {};
      
      Object.entries(variables).forEach(([key, value]) => {
        formattedVariables[key] = {
          value: value,
          type: typeof value === 'string' ? 'String' : 
                typeof value === 'number' ? 'Integer' :
                typeof value === 'boolean' ? 'Boolean' : 'String'
        };
      });

      const response = await fetch(`/api/tasks/${taskId}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          variables: formattedVariables,
          withVariablesInReturn: true,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to complete task');
      }

      setSelectedTask(null);
      
      // Refresh data
      await queryClient.invalidateQueries({ queryKey: ['/api/process-instances'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/stats'] });
      
      toast({
        title: "Success",
        description: "Task completed successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to complete task",
        variant: "destructive",
      });
    }
  };

  const handleStartNewCase = async (processId: string) => {
    try {
      const response = await fetch('/api/start-process-instance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          bpmnProcessId: processId,
          variables: {},
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to start new case');
      }

      // Refresh data to show the new instance
      await queryClient.invalidateQueries({ queryKey: ['/api/process-instances'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/stats'] });
      
      toast({
        title: "Success",
        description: "New case started successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to start new case",
        variant: "destructive",
      });
    }
  };

  const filteredInstances = processInstances?.filter(instance => {
    const matchesSearch = !searchQuery || 
      instance.bpmnProcessId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      instance.key.includes(searchQuery);
    
    const matchesStatus = !statusFilter || statusFilter === 'all' || instance.state === statusFilter;
    
    const matchesProcessType = !processTypeFilter || processTypeFilter === 'all' || 
      instance.bpmnProcessId.includes(processTypeFilter);
    
    return matchesSearch && matchesStatus && matchesProcessType;
  }) || [];

  // Group instances by process name
  const groupedProcesses = filteredInstances.reduce((groups: ProcessGroup[], instance) => {
    const existingGroup = groups.find(group => group.processId === instance.bpmnProcessId);
    
    if (existingGroup) {
      existingGroup.instances.push(instance);
    } else {
      groups.push({
        processName: instance.processName || instance.bpmnProcessId
          .split('-')
          .map(word => word.charAt(0).toUpperCase() + word.slice(1))
          .join(' '),
        processId: instance.bpmnProcessId,
        instances: [instance]
      });
    }
    
    return groups;
  }, []);

  if (instancesError) {
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white border-b border-gray-200 shadow-sm">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex justify-between items-center h-16">
              <div className="flex items-center">
                <img 
                  src="https://www.mandg.com/~/media/Images/M/MandG-Plc/logo/mandg-plc-logo.png?h=375&iar=0&w=375" 
                  alt="M&G Logo" 
                  className="h-10 w-auto mr-4"
                />
                <h1 className="text-2xl font-bold text-mg-green-900">M&G Process Portal</h1>
              </div>
            </div>
          </div>
        </header>
        
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <Card className="border-red-200">
            <CardContent className="pt-6">
              <div className="text-center">
                <AlertTriangle className="h-12 w-12 text-red-500 mx-auto mb-4" />
                <h2 className="text-xl font-semibold text-gray-900 mb-2">Connection Error</h2>
                <p className="text-gray-600 mb-4">
                  Failed to connect to Camunda Operate API. Please check your configuration:
                </p>
                <ul className="text-sm text-gray-500 text-left max-w-md mx-auto space-y-1">
                  <li>• Ensure CAMUNDA_OPERATE_URL is set correctly</li>
                  <li>• Verify CAMUNDA_API_TOKEN is valid</li>
                  <li>• Check if Camunda Operate is running and accessible</li>
                </ul>
                <Button onClick={handleRefresh} className="mt-4 bg-mg-green-600 hover:bg-mg-green-700">
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Retry Connection
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="flex items-center">
              <img 
                src="https://www.mandg.com/~/media/Images/M/MandG-Plc/logo/mandg-plc-logo.png?h=375&iar=0&w=375" 
                alt="M&G Logo" 
                className="h-10 w-auto mr-4"
              />
              <h1 className="text-2xl font-bold text-mg-green-900">M&G Process Portal</h1>
              <nav className="hidden md:ml-10 md:flex md:space-x-8">
                <span className="text-mg-green-900 font-medium border-b-2 border-mg-green-600 pb-2">
                  Cases
                </span>
                <span className="text-gray-700 hover:text-mg-green-700 font-medium cursor-pointer">
                  Reports
                </span>
                <span className="text-gray-700 hover:text-mg-green-700 font-medium cursor-pointer">
                  Analytics
                </span>
              </nav>
            </div>
            <div className="flex items-center space-x-4">
              <Button variant="ghost" size="sm" className="relative">
                <Bell className="h-5 w-5" />
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full h-5 w-5 flex items-center justify-center">
                  {stats?.overdueTasks || 0}
                </span>
              </Button>
              <div className="flex items-center space-x-2">
                <User className="h-8 w-8 text-gray-400" />
                <span className="text-sm font-medium text-gray-700">Process User</span>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Title and Controls */}
        <div className="mb-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-6">
            <h2 className="text-3xl font-bold text-gray-900 mb-4 sm:mb-0">
              Active Process Cases
            </h2>
            <div className="flex items-center space-x-4">
              <Button 
                onClick={handleRefresh}
                disabled={instancesLoading}
                className="bg-mg-green-600 hover:bg-mg-green-700 text-white"
              >
                {instancesLoading ? (
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4 mr-2" />
                )}
                Refresh
              </Button>
              <div className="relative">
                <Input
                  type="text"
                  placeholder="Search cases..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 w-64"
                />
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
              </div>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap gap-4 mb-6">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="ACTIVE">Active</SelectItem>
                <SelectItem value="COMPLETED">Completed</SelectItem>
                <SelectItem value="CANCELED">Canceled</SelectItem>
              </SelectContent>
            </Select>

            <Select value={processTypeFilter} onValueChange={setProcessTypeFilter}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="All Process Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Process Types</SelectItem>
                <SelectItem value="loan-approval">Loan Approval</SelectItem>
                <SelectItem value="customer-onboarding">Customer Onboarding</SelectItem>
                <SelectItem value="investment-review">Investment Review</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 bg-mg-green-100 rounded-lg flex items-center justify-center">
                      <Play className="h-4 w-4 text-mg-green-600" />
                    </div>
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Active Cases</p>
                    {statsLoading ? (
                      <Skeleton className="h-8 w-12" />
                    ) : (
                      <p className="text-2xl font-bold text-gray-900">
                        {stats?.activeCases || 0}
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 bg-yellow-100 rounded-lg flex items-center justify-center">
                      <Clock className="h-4 w-4 text-yellow-600" />
                    </div>
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Pending Tasks</p>
                    {statsLoading ? (
                      <Skeleton className="h-8 w-12" />
                    ) : (
                      <p className="text-2xl font-bold text-gray-900">
                        {stats?.pendingTasks || 0}
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center">
                      <User className="h-4 w-4 text-blue-600" />
                    </div>
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">My Tasks</p>
                    {statsLoading ? (
                      <Skeleton className="h-8 w-12" />
                    ) : (
                      <p className="text-2xl font-bold text-gray-900">
                        {stats?.myTasks || 0}
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 bg-red-100 rounded-lg flex items-center justify-center">
                      <AlertTriangle className="h-4 w-4 text-red-600" />
                    </div>
                  </div>
                  <div className="ml-4">
                    <p className="text-sm font-medium text-gray-600">Overdue</p>
                    {statsLoading ? (
                      <Skeleton className="h-8 w-12" />
                    ) : (
                      <p className="text-2xl font-bold text-gray-900">
                        {stats?.overdueTasks || 0}
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Process Instance Cards */}
        <div className="space-y-6">
          {instancesLoading ? (
            // Loading skeletons
            Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} className="overflow-hidden">
                <CardContent className="pt-6">
                  <div className="space-y-4">
                    <div className="flex items-start justify-between">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center space-x-3">
                          <Skeleton className="h-6 w-48" />
                          <Skeleton className="h-5 w-16" />
                        </div>
                        <div className="flex items-center space-x-4">
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-4 w-40" />
                          <Skeleton className="h-4 w-20" />
                        </div>
                      </div>
                      <Skeleton className="h-6 w-6" />
                    </div>
                    <div className="space-y-2">
                      <div className="flex justify-between">
                        <Skeleton className="h-4 w-16" />
                        <Skeleton className="h-4 w-20" />
                      </div>
                      <Skeleton className="h-2 w-full" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          ) : groupedProcesses.length === 0 ? (
            <Card>
              <CardContent className="pt-6">
                <div className="text-center py-12">
                  <Play className="h-12 w-12 text-gray-400 mx-auto mb-4" />
                  <h3 className="text-lg font-medium text-gray-900 mb-2">
                    No Active Process Cases
                  </h3>
                  <p className="text-gray-600 mb-4">
                    {processInstances?.length === 0 
                      ? "No process instances found. Make sure Camunda is running and has active processes."
                      : "No cases match your current filters."
                    }
                  </p>
                  {searchQuery || statusFilter || processTypeFilter ? (
                    <Button 
                      variant="outline" 
                      onClick={() => {
                        setSearchQuery("");
                        setStatusFilter("");
                        setProcessTypeFilter("");
                      }}
                    >
                      Clear Filters
                    </Button>
                  ) : (
                    <Button 
                      onClick={handleRefresh}
                      className="bg-mg-green-600 hover:bg-mg-green-700"
                    >
                      <RefreshCw className="h-4 w-4 mr-2" />
                      Refresh Data
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : (
            groupedProcesses.map((processGroup) => (
              <ProcessGroupCard
                key={processGroup.processId}
                processGroup={processGroup}
                onTaskClick={setSelectedTask}
                onStartNewCase={handleStartNewCase}
              />
            ))
          )}
        </div>

        {/* Load More Button (if needed for pagination) */}
        {groupedProcesses.length > 0 && (
          <div className="mt-8 flex justify-center">
            <Button 
              variant="outline"
              onClick={handleRefresh}
              disabled={instancesLoading}
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Refresh Cases
            </Button>
          </div>
        )}
      </main>

      {/* Task Form Modal */}
      <TaskFormModal
        task={selectedTask}
        isOpen={!!selectedTask}
        onClose={() => setSelectedTask(null)}
        onComplete={handleTaskComplete}
      />
    </div>
  );
}
