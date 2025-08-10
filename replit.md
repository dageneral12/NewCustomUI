# Overview

This is a full-stack workflow management application built with Express.js backend and React frontend. The application provides a dashboard for managing business process instances and tasks, similar to Camunda workflow management systems. It features a comprehensive UI for viewing process instances, handling tasks, and completing workflow forms.

## Recent Changes (August 10, 2025)
- **Fixed Task Type Handling**: Properly distinguishes between USER_TASK (completable via API) and JOB_WORKER (handled by external workers) to prevent 404 errors
- **Implemented Auto-Sync**: Automatic data refresh after task completion eliminates need for manual refresh button clicking
- **Enhanced Duplicate Prevention**: Improved filtering ensures completed tasks don't reappear and only CREATED state tasks are synced
- **Smart Variable Loading**: Variables now load only form-required fields (2-3 variables) instead of all process variables, with requiredVariables array support
- **Enhanced Form Schema Parsing**: JSON normalization properly handles nested Camunda form schemas with component extraction
- **Comprehensive Type Preservation**: Enhanced data type handling with validation for Date/DateTime, JSON, and numeric types throughout workflow
- **Improved Task Completion Logic**: Better variable filtering, type conversion validation, and empty value handling for Camunda API compatibility

# User Preferences

Preferred communication style: Simple, everyday language.

# System Architecture

## Frontend Architecture
- **Framework**: React with TypeScript using Vite as the build tool
- **Styling**: Tailwind CSS with shadcn/ui component library for consistent, modern UI components
- **State Management**: TanStack Query (React Query) for server state management with custom query client configuration
- **Routing**: Wouter for lightweight client-side routing
- **Forms**: React Hook Form with Zod validation for type-safe form handling
- **UI Components**: Extensive use of Radix UI primitives through shadcn/ui for accessibility and customization

## Backend Architecture
- **Framework**: Express.js with TypeScript for the REST API server
- **Database ORM**: Drizzle ORM with PostgreSQL dialect for type-safe database operations
- **Session Management**: Connect-pg-simple for PostgreSQL-based session storage
- **Development**: Hot module replacement via Vite integration in development mode
- **Build System**: ESBuild for server bundling and Vite for client bundling

## Data Storage Solutions
- **Primary Database**: PostgreSQL with Neon Database serverless driver for scalable cloud database operations
- **Schema Management**: Drizzle Kit for database migrations and schema management
- **Storage Interface**: Abstract storage interface with in-memory implementation for development/testing

## Database Schema Design
The application manages three core entities:
- **Process Instances**: Tracks workflow executions with state, timing, and hierarchy information
- **Tasks**: Manages individual work items with assignees, priorities, and form associations
- **Forms**: Stores form definitions and configurations for task completion
All entities include JSON variable storage for flexible data handling and proper timestamp tracking.

## Authentication and Authorization
- **Session-based Authentication**: Using Express sessions with PostgreSQL storage
- **Camunda OAuth2 Integration**: Dual token management with separate authentication for Operate API (`operate.camunda.io`) and REST API (`zeebe.camunda.io`)
- **Automatic Token Refresh**: Both tokens refresh automatically every 5 minutes with proper expiry tracking
- **Environment Configuration**: Uses standard Camunda environment variables (CAMUNDA_CLIENT_ID, CAMUNDA_CLIENT_SECRET, CAMUNDA_CLUSTER_ID, CAMUNDA_REGION)
- **URL Construction**: Automatically builds both Operate URL and REST API URL from cluster ID and region
- **Security**: CORS handling and request logging middleware for API monitoring
- **Retry Logic**: Limited Camunda API polling (max 3 attempts, 5-minute cooldown) to prevent excessive API calls
- **Manual Refresh**: POST /api/process-instances/refresh endpoint for user-initiated data synchronization
- **Process Creation**: Full integration with Camunda REST API `/v2/process-instances` endpoint for creating real process instances
- **Process Definitions**: Fetches available deployed processes via Operate API `/v1/process-definitions/search` endpoint
- **Task Variables**: Complete integration with Camunda Tasklist API `/v1/tasks/{taskId}/variables/search` endpoint for loading real process variables in forms
- **Form Schema Integration**: Full implementation of Camunda Tasklist API `/v1/forms/{formKey}` endpoint with proper form schema parsing and rendering
- **Dynamic Form Generation**: Intelligent fallback form generation for tasks without attached Camunda forms, with process-specific field templates
- **Enhanced Form Rendering**: Support for all Camunda form field types including select dropdowns, date fields, text inputs, and textareas with proper validation
- **Task Completion**: Proper integration with Zeebe REST API `/v2/user-tasks/{taskId}/completion` endpoint (v2 API) with correct variable format conversion and data type preservation
- **Variable Type Preservation**: Complete data type handling system that preserves original Camunda variable types (String, Integer, Boolean, Double, Json) throughout the form rendering and task completion process
- **Task-Specific Variable Loading**: Variables are fetched only for the specific task being rendered using Tasklist API `/v1/tasks/{taskId}/variables/search` endpoint, not all process variables
- **Triple Authentication**: Separate OAuth2 tokens for Operate API (`operate.camunda.io`), REST API (`zeebe.camunda.io`), and Tasklist API (`tasklist.camunda.io`)

## External Service Integrations
- **Camunda Platform**: Integration with Camunda Operate API for process engine connectivity
- **Development Tools**: Replit-specific plugins for development environment integration
- **Monitoring**: Custom request logging with response time tracking and JSON response capture

## API Design Patterns
- **RESTful Architecture**: Standard HTTP methods with proper status codes and error handling
- **Type Safety**: Zod schemas for request/response validation with shared types between client and server
- **Error Handling**: Centralized error middleware with proper HTTP status code mapping
- **Response Format**: Consistent JSON responses with comprehensive logging

# External Dependencies

## Core Framework Dependencies
- **Database**: PostgreSQL with Neon serverless driver and Drizzle ORM
- **UI Framework**: React with Radix UI components via shadcn/ui
- **Build Tools**: Vite for frontend bundling and ESBuild for backend compilation
- **Type Safety**: TypeScript with Zod for runtime validation

## Development and Deployment
- **Development Environment**: Replit-specific tooling and cartographer integration
- **Session Storage**: connect-pg-simple for PostgreSQL session management
- **Date Handling**: date-fns for consistent date manipulation across the application
- **Form Management**: React Hook Form with resolver integration for validation

## Third-party Service Integrations
- **Camunda Platform**: External workflow engine integration via REST API
- **Cloud Database**: Neon Database for serverless PostgreSQL hosting
- **Development Tools**: Replit platform integration for cloud-based development