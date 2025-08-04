import { config } from 'dotenv';

config();

console.log('Environment variables loaded:');
console.log('CAMUNDA_CLIENT_ID:', process.env.CAMUNDA_CLIENT_ID ? 'SET' : 'NOT SET');
console.log('CAMUNDA_CLIENT_SECRET:', process.env.CAMUNDA_CLIENT_SECRET ? 'SET' : 'NOT SET'); 
console.log('CAMUNDA_CLUSTER_ID:', process.env.CAMUNDA_CLUSTER_ID || 'NOT SET');
console.log('CAMUNDA_REGION:', process.env.CAMUNDA_REGION || 'NOT SET');
console.log('NODE_ENV:', process.env.NODE_ENV || 'NOT SET');

console.log('\nAll env vars that start with CAMUNDA:');
Object.keys(process.env)
  .filter(key => key.startsWith('CAMUNDA'))
  .forEach(key => console.log(`${key}:`, process.env[key]));