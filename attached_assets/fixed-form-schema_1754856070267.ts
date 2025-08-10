// Get task form schema using Tasklist API - FIXED VERSION
app.get("/api/tasks/:taskId/form", async (req, res) => {
  try {
    const { taskId } = req.params;
    
    const accessToken = await getTasklistAccessToken();
    if (!accessToken) {
      return res.status(503).json({ message: 'Camunda Tasklist API not available' });
    }

    try {
      // First get task details to find the form ID
      const taskResponse = await fetchFromCamundaTasklist(`/v1/tasks/${taskId}`, {
        method: 'GET'
      });
      
      console.log(`Task details for ${taskId}:`, JSON.stringify(taskResponse, null, 2));
      
      // Check if task has a form ID
      if (taskResponse.formKey) {
        // Fetch form using the correct Tasklist API endpoint with required processDefinitionKey
        const formResponse = await fetchFromCamundaTasklist(`/v1/forms/${taskResponse.formKey}?processDefinitionKey=${taskResponse.processDefinitionKey}`, {
          method: 'GET'
        });
        
        console.log(`Form schema for task ${taskId} (formKey: ${taskResponse.formKey}):`, JSON.stringify(formResponse, null, 2));
        
        // Parse and normalize the form schema
        let normalizedSchema = formResponse;
        
        // Handle nested JSON schema from Camunda
        if (formResponse?.schema && typeof formResponse.schema === 'string') {
          try {
            const parsedSchema = JSON.parse(formResponse.schema);
            normalizedSchema = {
              ...formResponse,
              schema: parsedSchema,
              components: parsedSchema.components || []
            };
          } catch (parseError) {
            console.error('Failed to parse form schema JSON:', parseError);
          }
        }
        
        // Ensure components exist for frontend processing
        if (!normalizedSchema.components && normalizedSchema.schema?.components) {
          normalizedSchema.components = normalizedSchema.schema.components;
        }
        
        res.json(normalizedSchema);
      } else {
        // No form attached to task, generate a default form
        console.log(`No form attached to task ${taskId}, generating default form`);
        const defaultForm = generateDefaultFormForTask(taskResponse);
        console.log(`Generated default form for task ${taskId}:`, JSON.stringify(defaultForm, null, 2));
        res.json(defaultForm);
      }
    } catch (error) {
      console.error('Failed to fetch task form:', error);
      
      // Try to fetch task details for fallback form generation
      try {
        const taskResponse = await fetchFromCamundaTasklist(`/v1/tasks/${taskId}`, {
          method: 'GET'
        });
        
        const defaultForm = generateDefaultFormForTask(taskResponse);
        console.log(`Generated fallback form for task ${taskId}:`, JSON.stringify(defaultForm, null, 2));
        res.json(defaultForm);
      } catch (taskError) {
        console.error('Failed to fetch task details for fallback:', taskError);
        res.status(500).json({ 
          message: 'Failed to fetch task form from Camunda',
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }
  } catch (error) {
    console.error('Error in task form endpoint:', error);
    res.status(500).json({ 
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});