// Shared infrastructure of the test environment ("pruebas"):
// logs, Container Apps environment, PostgreSQL, e-mail and file storage.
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
// Storage account names: 3-24 lowercase letters and digits, globally unique.
var storageAccountName = '${replace(prefix, '-', '')}st${suffix}'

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

// Require TLS before applying the Azure-wide firewall rule (AR-14).
resource requireSecureTransport 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: postgres
  name: 'require_secure_transport'
  properties: {
    value: 'on'
    source: 'user-override'
  }
  dependsOn: [
    database
  ]
}

// AR-14: Azure-wide access is temporary and limited to the test environment.
resource allowAzureServices 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: postgres
  name: 'AllowAllAzureServicesAndResourcesWithinAzureIps'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
  dependsOn: [
    requireSecureTransport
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

// File storage (ADR-013): private, locally redundant, in the same region.
// No anonymous access at all; the apps use a connection string passed as a
// container secret, like e-mail. Nothing is reachable through public URLs.
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageAccountName
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  properties: {
    accessTier: 'Hot'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: true
    allowCrossTenantReplication: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    publicNetworkAccess: 'Enabled'
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    // Files are write-once; soft delete covers an accidental deletion.
    deleteRetentionPolicy: {
      enabled: true
      days: 7
    }
  }
}

resource filesContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'files'
  properties: {
    publicAccess: 'None'
  }
}

// Backstop for original captures. The account's seven-day soft delete still applies.
resource originalRetention 'Microsoft.Storage/storageAccounts/managementPolicies@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    policy: {
      rules: [
        {
          name: 'expire-capture-originals'
          enabled: true
          type: 'Lifecycle'
          definition: {
            filters: {
              blobTypes: [
                'blockBlob'
              ]
              prefixMatch: [
                'files/captures/'
              ]
            }
            actions: {
              baseBlob: {
                delete: {
                  daysAfterCreationGreaterThan: 120
                }
              }
            }
          }
        }
      ]
    }
  }
}

// No secrets here: web.bicep and worker.bicep read the keys themselves.
output environmentName string = environment.name
output pgServerName string = postgres.name
output pgServerFqdn string = postgres.properties.fullyQualifiedDomainName
output pgAdminLogin string = pgAdminLogin
output databaseName string = database.name
output communicationServiceName string = communicationService.name
output emailFrom string = 'DoNotReply@${emailDomain.properties.mailFromSenderDomain}'
output storageAccountName string = storage.name
output filesContainerName string = filesContainer.name
