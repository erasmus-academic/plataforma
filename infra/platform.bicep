// Shared infrastructure of the test environment ("pruebas"):
// logs, Container Apps environment, PostgreSQL and e-mail.
// Deployed to an existing resource group; creates no role assignments.
// The web app lives in web.bicep so migrations can run between the two.

targetScope = 'resourceGroup'

@description('Region of every regional resource.')
param location string = 'spaincentral'

@description('Name prefix of the resources.')
param prefix string = 'ea-pruebas'

@description('Administrator login of the PostgreSQL server.')
param pgAdminLogin string = 'eaadmin'

@description('Administrator password of the PostgreSQL server.')
@secure()
param pgAdminPassword string

@description('Name of the application database.')
param databaseName string = 'erasmus'

// Short suffix for names that must be globally unique. web.bicep derives the
// same names from the same inputs.
var suffix = take(uniqueString(resourceGroup().id), 6)
var logsName = '${prefix}-logs'
var environmentName = '${prefix}-env'
var pgServerName = '${prefix}-pg-${suffix}'
var emailServiceName = '${prefix}-email-${suffix}'
var communicationServiceName = '${prefix}-acs-${suffix}'

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: logsName
  location: location
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
    workspaceCapping: {
      dailyQuotaGb: 1
    }
  }
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: environmentName
  location: location
  properties: {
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

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: pgServerName
  location: location
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    version: '17'
    administratorLogin: pgAdminLogin
    administratorLoginPassword: pgAdminPassword
    authConfig: {
      activeDirectoryAuth: 'Disabled'
      passwordAuth: 'Enabled'
    }
    storage: {
      storageSizeGB: 32
    }
    backup: {
      backupRetentionDays: 7
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
    network: {
      publicNetworkAccess: 'Enabled'
    }
  }
}

// The operations below are chained because a flexible server accepts only one
// configuration change at a time.
resource database 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: postgres
  name: databaseName
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

// 0.0.0.0 - 0.0.0.0 means "Azure services and resources within Azure IPs"
// (how the Container App reaches the database). It is not open to the internet.
resource allowAzureServices 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: postgres
  name: 'AllowAllAzureServicesAndResourcesWithinAzureIps'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
  dependsOn: [
    database
  ]
}

resource requireSecureTransport 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: postgres
  name: 'require_secure_transport'
  properties: {
    value: 'on'
    source: 'user-override'
  }
  dependsOn: [
    allowAzureServices
  ]
}

resource emailService 'Microsoft.Communication/emailServices@2023-04-01' = {
  name: emailServiceName
  location: 'global'
  properties: {
    dataLocation: 'Europe'
  }
}

resource emailDomain 'Microsoft.Communication/emailServices/domains@2023-04-01' = {
  parent: emailService
  name: 'AzureManagedDomain'
  location: 'global'
  properties: {
    domainManagement: 'AzureManaged'
  }
}

resource communicationService 'Microsoft.Communication/communicationServices@2023-04-01' = {
  name: communicationServiceName
  location: 'global'
  properties: {
    dataLocation: 'Europe'
    linkedDomains: [
      emailDomain.id
    ]
  }
}

// No secrets here: web.bicep reads the keys itself.
output environmentName string = environment.name
output pgServerName string = postgres.name
output pgServerFqdn string = postgres.properties.fullyQualifiedDomainName
output pgAdminLogin string = pgAdminLogin
output databaseName string = database.name
output communicationServiceName string = communicationService.name
output emailFrom string = 'DoNotReply@${emailDomain.properties.mailFromSenderDomain}'
