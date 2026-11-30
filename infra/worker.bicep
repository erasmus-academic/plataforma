// The background worker of the test environment ("pruebas") as an Azure
// Container Apps Job (ADR-012). It runs on a schedule and can be started by
// hand; each run executes every due job and exits, so nothing runs (or costs)
// while there is no work. Needs the resources of platform.bicep and an
// already migrated database. The database URL goes straight into a job
// secret; it is never an output.

targetScope = 'resourceGroup'

@description('Region of the job.')
param location string = 'spaincentral'

@description('Name prefix; must match the one used for platform.bicep.')
param prefix string = 'ea-pruebas'

@description('Full image reference, for example ghcr.io/erasmus-academic/plataforma-worker:<git sha>.')
param image string

@description('Administrator login of the PostgreSQL server.')
param pgAdminLogin string = 'eaadmin'

@description('Administrator password of the PostgreSQL server.')
@secure()
param pgAdminPassword string

@description('Name of the application database.')
param databaseName string = 'erasmus'

@description('When the scheduled run starts, as a cron expression in UTC.')
param cronExpression string = '0 3 * * *'

@description('Longest a single run may take, in seconds.')
param replicaTimeoutSeconds int = 1800

// Same derivation as platform.bicep.
var suffix = take(uniqueString(resourceGroup().id), 6)
var environmentName = '${prefix}-env'
var pgServerName = '${prefix}-pg-${suffix}'
var jobName = '${prefix}-worker'

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: environmentName
}

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' existing = {
  name: pgServerName
}

// verify-full makes node-pg check the certificate chain and the host name.
var databaseUrl = 'postgresql://${uriComponent(pgAdminLogin)}:${uriComponent(pgAdminPassword)}@${postgres.properties.fullyQualifiedDomainName}:5432/${databaseName}?sslmode=verify-full'

resource worker 'Microsoft.App/jobs@2024-03-01' = {
  name: jobName
  location: location
  properties: {
    environmentId: environment.id
    configuration: {
      triggerType: 'Schedule'
      scheduleTriggerConfig: {
        cronExpression: cronExpression
        parallelism: 1
        replicaCompletionCount: 1
      }
      replicaTimeout: replicaTimeoutSeconds
      // Failed jobs are retried by the queue itself, not by restarting the run.
      replicaRetryLimit: 0
      secrets: [
        {
          name: 'database-url'
          value: databaseUrl
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'worker'
          image: image
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'NODE_ENV', value: 'production' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
          ]
        }
      ]
    }
  }
}

output jobName string = worker.name
