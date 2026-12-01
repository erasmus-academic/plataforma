// The web app of the test environment ("pruebas") as a Container App.
// Needs the resources of platform.bicep and an already migrated database.
// Secrets are read here (listKeys) or passed as secure parameters and go
// straight into Container App secrets; none is ever an output.

targetScope = 'resourceGroup'

@description('Region of the Container App.')
param location string = 'spaincentral'

@description('Name prefix; must match the one used for platform.bicep.')
param prefix string = 'ea-pruebas'

@description('Full image reference, for example ghcr.io/erasmus-academic/plataforma-web:<git sha>.')
param image string

@description('Administrator login of the PostgreSQL server.')
param pgAdminLogin string = 'eaadmin'

@description('Administrator password of the PostgreSQL server.')
@secure()
param pgAdminPassword string

@description('Name of the application database.')
param databaseName string = 'erasmus'

@description('Secret used by Better Auth (at least 32 characters).')
@secure()
param betterAuthSecret string

@description('Optional Sentry DSN for server errors. Empty disables reporting.')
@secure()
param sentryDsn string = ''

@description('Application name shown to users (authenticator apps, e-mails).')
param appDisplayName string = 'Erasmus Academic (pruebas)'

// Same derivation as platform.bicep.
var suffix = take(uniqueString(resourceGroup().id), 6)
var environmentName = '${prefix}-env'
var pgServerName = '${prefix}-pg-${suffix}'
var emailServiceName = '${prefix}-email-${suffix}'
var communicationServiceName = '${prefix}-acs-${suffix}'
var appName = '${prefix}-web'
var sentryEnabled = !empty(trim(sentryDsn))

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: environmentName
}

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' existing = {
  name: pgServerName
}

resource emailService 'Microsoft.Communication/emailServices@2023-04-01' existing = {
  name: emailServiceName
}

resource emailDomain 'Microsoft.Communication/emailServices/domains@2023-04-01' existing = {
  parent: emailService
  name: 'AzureManagedDomain'
}

resource communicationService 'Microsoft.Communication/communicationServices@2023-04-01' existing = {
  name: communicationServiceName
}

// verify-full makes node-pg check the certificate chain and the host name
// against the public roots bundled with Node; it never disables verification.
var databaseUrl = 'postgresql://${uriComponent(pgAdminLogin)}:${uriComponent(pgAdminPassword)}@${postgres.properties.fullyQualifiedDomainName}:5432/${databaseName}?sslmode=verify-full'

resource web 'Microsoft.App/containerApps@2024-03-01' = {
  name: appName
  location: location
  properties: {
    managedEnvironmentId: environment.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3000
        transport: 'auto'
        allowInsecure: false
      }
      secrets: [
        {
          name: 'database-url'
          value: databaseUrl
        }
        {
          name: 'better-auth-secret'
          value: betterAuthSecret
        }
        {
          name: 'acs-connection-string'
          value: communicationService.listKeys().primaryConnectionString
        }
        // Keep a harmless value for old revisions that still reference the secret.
        { name: 'sentry-dsn', value: sentryEnabled ? sentryDsn : 'disabled' }
      ]
    }
    template: {
      containers: [
        {
          name: 'web'
          image: image
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'NODE_ENV', value: 'production' }
            { name: 'PORT', value: '3000' }
            { name: 'BETTER_AUTH_URL', value: 'https://${appName}.${environment.properties.defaultDomain}' }
            { name: 'APP_NAME', value: appDisplayName }
            { name: 'EMAIL_TRANSPORT', value: 'azure' }
            { name: 'EMAIL_FROM', value: 'DoNotReply@${emailDomain.properties.mailFromSenderDomain}' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'BETTER_AUTH_SECRET', secretRef: 'better-auth-secret' }
            { name: 'ACS_CONNECTION_STRING', secretRef: 'acs-connection-string' }
            ...(sentryEnabled ? [{ name: 'SENTRY_DSN', secretRef: 'sentry-dsn' }] : [])
          ]
          probes: [
            {
              type: 'Liveness'
              httpGet: {
                path: '/api/health'
                port: 3000
              }
              initialDelaySeconds: 5
              periodSeconds: 30
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/api/health'
                port: 3000
              }
              initialDelaySeconds: 3
              periodSeconds: 10
            }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 2
        rules: [
          {
            name: 'http'
            http: {
              metadata: {
                concurrentRequests: '50'
              }
            }
          }
        ]
      }
    }
  }
}

output appName string = web.name
output url string = 'https://${web.properties.configuration.ingress.fqdn}'
