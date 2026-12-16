// Resource-group scope. Apply the foundation and bootstrap the database first.
import { storageName } from 'modules/storage.bicep'
var location = 'eastus2'
var prefix = 'lb-demo'

@description('GitHub username of the read-only registry account. Store its token in Key Vault.')
@minLength(1)
param registryUsername string

var registries = [
  {
    server: 'ghcr.io'
    username: registryUsername
    passwordSecretRef: 'ghcr-pull'
  }
]

@description('Omit until the first migration succeeds. Use reviewed SHA-256 hex without its prefix.')
@minLength(64)
@maxLength(64)
param runtimeDigest string?

@minLength(64)
@maxLength(64)
param migratorDigest string

@description('Verified ingress proxy network in CIDR form for the one trusted hop.')
@minLength(1)
param ingressProxyNetwork string

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: '${prefix}-${uniqueString(resourceGroup().id)}-kv'
}

resource runtime 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: '${prefix}-runtime'
}

resource migrator 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: '${prefix}-migrator'
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: '${prefix}-cae'
}

var appName = '${prefix}-app'
resource app 'Microsoft.App/containerApps@2024-03-01' = if (runtimeDigest != null) {
  name: appName
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${runtime.id}': {} }
  }
  properties: {
    managedEnvironmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registries
      secrets: [
        {
          name: 'connectionstrings-default'
          identity: runtime.id
          keyVaultUrl: '${vault.properties.vaultUri}secrets/connectionstrings-default'
        }
        {
          name: 'ghcr-pull'
          identity: runtime.id
          keyVaultUrl: '${vault.properties.vaultUri}secrets/ghcr-pull'
        }
      ]
      ingress: {
        external: false
        allowInsecure: false
        targetPort: 8080
        transport: 'auto'
      }
    }
    template: {
      containers: [
        {
          name: 'web'
          image: 'ghcr.io/jwh3times/leasebook@sha256:${runtimeDigest}'
          env: [
            { name: 'ASPNETCORE_ENVIRONMENT', value: 'Production' }
            { name: 'AllowedHosts', value: '${appName}.internal.${environment.properties.defaultDomain}' }
            { name: 'ForwardedHeaders__Enabled', value: 'true' }
            { name: 'ForwardedHeaders__KnownNetworks__0', value: ingressProxyNetwork }
            { name: 'AZURE_CLIENT_ID', value: runtime.properties.clientId }
            { name: 'Reporting__RequireBlobStorage', value: 'true' }
            { name: 'Reporting__ArtifactStorageAccount', value: storageName('demo', resourceGroup().id) }
            { name: 'DataProtection__KeyVaultKeyUri', value: '${vault.properties.vaultUri}keys/dataprotection' }
            { name: 'ConnectionStrings__Default', secretRef: 'connectionstrings-default' }
            { name: 'Logging__LogLevel__Microsoft.EntityFrameworkCore.Database.Command', value: 'None' }
            { name: 'Logging__LogLevel__Microsoft.EntityFrameworkCore.Update', value: 'None' }
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 1
        rules: [
          {
            name: 'requests'
            http: { metadata: { concurrentRequests: '10' } }
          }
        ]
      }
    }
  }
}

resource job 'Microsoft.App/jobs@2024-03-01' = {
  name: '${prefix}-migrate'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${migrator.id}': {} }
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      registries: registries
      replicaTimeout: 1800
      replicaRetryLimit: 0
      manualTriggerConfig: {
        parallelism: 1
        replicaCompletionCount: 1
      }
      secrets: [
        {
          name: 'connectionstrings-migrations'
          identity: migrator.id
          keyVaultUrl: '${vault.properties.vaultUri}secrets/connectionstrings-migrations'
        }
        {
          name: 'ghcr-pull'
          identity: migrator.id
          keyVaultUrl: '${vault.properties.vaultUri}secrets/ghcr-pull'
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'migrate'
          image: 'ghcr.io/jwh3times/leasebook-migrator@sha256:${migratorDigest}'
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: [
            { name: 'ConnectionStrings__Migrations', secretRef: 'connectionstrings-migrations' }
            { name: 'LEASEBOOK_REQUIRE_VERIFIED_POSTGRES_TLS', value: 'true' }
          ]
        }
      ]
    }
  }
}

output resourceGroupName string = resourceGroup().name
output appTarget string = appName
output migratorJobName string = job.name
