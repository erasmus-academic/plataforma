// The background worker of the test environment ("pruebas") as an Azure
// Container Apps Job (ADR-012). It runs on a schedule and can be started by
// hand; each run executes every due job and exits, so nothing runs (or costs)
// while there is no work. Needs the resources of platform.bicep and an
// already migrated database. The database URL goes straight into a job
// secret; it is never an output.
//
// The job has its own Container Apps environment: the web app's environment
// was created as "express", which does not support jobs (AR-11). This one is
// a workload profiles environment with only the Consumption profile, which
// has no fixed cost: only running executions are billed.

targetScope = 'resourceGroup'

@description('Region of the job.')
param location string = 'spaincentral'

@description('Name prefix; must match the one used for platform.bicep.')
param prefix string = 'ea-pruebas'

@description('Full image reference, for example ghcr.io/erasmust/plataforma-worker:<git sha>.')
param image string

@description('Password of the PostgreSQL application login ea_app.')
@secure()
@minLength(1)
param pgAppPassword string

@description('Optional Sentry DSN for worker errors. Empty disables reporting.')
@secure()
param sentryDsn string = ''

@description('Name of the application database.')
param databaseName string = 'erasmus'

@description('When the scheduled run starts, as a cron expression in UTC.')
param cronExpression string = '0 3 * * *'

@description('Longest a single run may take, in seconds.')
param replicaTimeoutSeconds int = 1800

@description('Optional JSON array of bounded public academic source sync targets (outside business logic, never secrets).')
param sourceSyncTargetsJson string = ''

// Same derivation as platform.bicep.
var suffix = take(uniqueString(resourceGroup().id), 6)
var logsName = '${prefix}-logs'
var jobsEnvironmentName = '${prefix}-jobs-env'
var storageAccountName = '${replace(prefix, '-', '')}st${suffix}'
var pgServerName = '${prefix}-pg-${suffix}'
var jobName = '${prefix}-worker'
var sentryEnabled = !empty(trim(sentryDsn))
var sourceSyncEnabled = !empty(trim(sourceSyncTargetsJson))

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: storageAccountName
}

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = {
  name: logsName
}

// environmentMode is set explicitly: without it, Azure may create an
// express environment, where jobs are not supported.
resource jobsEnvironment 'Microsoft.App/managedEnvironments@2026-07-01' = {
  name: jobsEnvironmentName
  location: location
  properties: {
    environmentMode: 'WorkloadProfiles'
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
    zoneRedundant: false
  }
}

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' existing = {
  name: pgServerName
}

// verify-full makes node-pg check the certificate chain and the host name.
var databaseUrl = 'postgresql://ea_app:${uriComponent(pgAppPassword)}@${postgres.properties.fullyQualifiedDomainName}:5432/${databaseName}?sslmode=verify-full'

resource worker 'Microsoft.App/jobs@2026-07-01' = {
  name: jobName
  location: location
  properties: {
    environmentId: jobsEnvironment.id
    workloadProfileName: 'Consumption'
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
        {
          name: 'files-connection-string'
          value: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
        }
        ...(sentryEnabled ? [{ name: 'sentry-dsn', value: sentryDsn }] : [])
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
            { name: 'FILES_DRIVER', value: 'azure' }
            { name: 'FILES_CONTAINER', value: 'files' }
            { name: 'AZURE_STORAGE_CONNECTION_STRING', secretRef: 'files-connection-string' }
            ...(sentryEnabled ? [{ name: 'SENTRY_DSN', secretRef: 'sentry-dsn' }] : [])
            ...(sourceSyncEnabled ? [{ name: 'SOURCE_SYNC_TARGETS', value: sourceSyncTargetsJson }] : [])
          ]
        }
      ]
    }
  }
}

output jobName string = worker.name
output jobsEnvironmentName string = jobsEnvironment.name
