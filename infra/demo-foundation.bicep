// Dedicated demo resource group. Enable secret grants after the operator stores both connections.
import { storageName } from 'modules/storage.bicep'
param grantDatabaseAccess bool = false

var secretsUser = '4633458b-17de-408a-b874-0445c86b69e6'
var cryptoUser = '12338af0-0e69-4776-bea7-57ae8d297424'
var prefix = 'lb-demo'
var location = 'eastus2'
var vaultPrefix = '${prefix}-${uniqueString(resourceGroup().id)}'

module vaultSetup 'modules/vault.bicep' = {
  name: 'demo-vault'
  params: {
    prefix: vaultPrefix
    location: location
  }
}

module storage 'modules/storage.bicep' = {
  name: 'demo-storage'
  params: {
    env: 'demo'
    location: location
  }
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${prefix}-cae'
  location: location
  properties: {
    workloadProfiles: [
      { name: 'Consumption', workloadProfileType: 'Consumption' }
    ]
  }
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: '${vaultPrefix}-kv'
}

resource runtime 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-runtime'
  location: location
}

resource statements 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' existing = {
  name: '${storageName('demo', resourceGroup().id)}/default/statements'
}

resource statementRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'statement-artifacts')
  properties: {
    roleName: 'LeaseBook statement reader and creator ${uniqueString(resourceGroup().id)}'
    type: 'CustomRole'
    assignableScopes: [resourceGroup().id]
    permissions: [
      {
        actions: []
        dataActions: [
          'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read'
          'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/add/action'
        ]
      }
    ]
  }
}

resource statementAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: statements
  name: guid(statements.id, runtime.id, statementRole.id)
  properties: {
    roleDefinitionId: statementRole.id
    principalId: runtime.properties.principalId
    principalType: 'ServicePrincipal'
  }
  dependsOn: [storage]
}

resource runtimeSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' existing = {
  parent: vault
  name: 'connectionstrings-default'
}

resource runtimeRead 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (grantDatabaseAccess) {
  scope: runtimeSecret
  name: guid(runtimeSecret.id, runtime.id, secretsUser)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', secretsUser)
    principalId: runtime.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource migrator 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-migrator'
  location: location
}

resource migratorSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' existing = {
  parent: vault
  name: 'connectionstrings-migrations'
}

resource migratorRead 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (grantDatabaseAccess) {
  scope: migratorSecret
  name: guid(migratorSecret.id, migrator.id, secretsUser)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', secretsUser)
    principalId: migrator.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource wrappingKey 'Microsoft.KeyVault/vaults/keys@2023-07-01' existing = {
  parent: vault
  name: 'dataprotection'
}

resource wrap 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: wrappingKey
  name: guid(wrappingKey.id, runtime.id, cryptoUser)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', cryptoUser)
    principalId: runtime.properties.principalId
    principalType: 'ServicePrincipal'
  }
  dependsOn: [vaultSetup]
}

output vaultName string = vaultSetup.outputs.name
output storageName string = storage.outputs.name
output environmentDomain string = environment.properties.defaultDomain
