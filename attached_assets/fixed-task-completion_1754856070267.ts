// Complete a task - FIXED VERSION with proper type handling
app.post("/api/tasks/:taskId/complete", async (req, res) => {
  try {
    const { taskId } = req.params;
    const { variables, variableTypes } = req.body;

    // First, try to complete the task in Camunda using correct v2 REST API
    const task = await storage.getTask(taskId);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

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

              console.log(`Submitting variables to Camunda:`, JSON.stringify(camundaVariables, null, 2));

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
    try {
      await syncProcessInstancesFromCamunda();
      console.log('Automatic sync completed after task completion');
    } catch (syncError) {
      console.error('Failed to sync after task completion:', syncError);
      // Don't fail the request if sync fails
    }

    res.json({ 
      success: true, 
      task: updatedTask, 
      synced: true,
      camundaCompleted: camundaCompletionSuccess
    });
    
  } catch (error) {
    console.error('Error completing task:', error);
    res.status(500).json({ 
      message: 'Failed to complete task',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});