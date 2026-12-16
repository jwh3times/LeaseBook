// Apply incrementally after the operator stores the read-only registry token.
// Keep these grants independent of database bootstrap and workload creation.
var prefix = 'lb-demo'
var roles = ['runtime', 'migrator']
var secretsUser = '4633458b-17de-408a-b874-0445c86b69e6'

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: '${prefix}-${uniqueString(resourceGroup().id)}-kv'
}

resource pullSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' existing = {
  parent: vault
  name: 'ghcr-pull'
}

resource identities 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = [for role in roles: {
  name: '${prefix}-${role}'
}]

resource readers 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for i in range(0, length(roles)): {
  scope: pullSecret
  name: guid(pullSecret.id, identities[i].id, secretsUser)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', secretsUser)
    principalId: identities[i].properties.principalId
    principalType: 'ServicePrincipal'
  }
}]
