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