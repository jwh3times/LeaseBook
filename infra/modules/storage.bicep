// Storage account with the blob containers used from M5 (owner statements, tenant documents).
@allowed(['dev', 'prod', 'demo'])
param env string
param location string

@export()
func storageName(environmentName string, groupId string) string => take('lb${environmentName}storage${uniqueString(groupId)}', 24)

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName(env, resourceGroup().id)
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
    // Entra only: the account keys and any SAS derived from them are refused. Set before anything
    // reads or writes these containers, so the artifact store is built against managed identity from
    // its first line — turning this off later would mean auditing every caller that grew up on a key.
    allowSharedKeyAccess: false
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

resource statements 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'statements'
}

resource documents 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'documents'
}

output name string = storage.name
