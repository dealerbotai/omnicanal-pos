import { IPC_CHANNELS } from '../../shared/ipc-channels'
import {
  getAssistantConfig,
  runOmniAssistant,
  saveAssistantConfig
} from '../assistant/omni-assistant.service'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { requireAuth, requirePermission } from '../security/auth'

export function registerAssistantHandlers(): void {
  registerModularIpcHandler<{ tenantId?: string }>(
    {
      channel: IPC_CHANNELS.assistant.getConfig,
      requireSession: true
    },
    (params) => {
      const session = requireAuth()
      const tenantId = params?.tenantId || session.tenantId || 'eskinboots'
      return getAssistantConfig(tenantId)
    }
  )

  registerModularIpcHandler<{
    tenantId?: string
    provider?: 'gemini' | 'groq' | null
    apiKey?: string | null
    groqApiKey?: string | null
    model?: string | null
  }>(
    {
      channel: IPC_CHANNELS.assistant.saveConfig,
      permission: 'config.view',
      mutation: {
        module: 'assistant',
        action: 'CONFIG_SAVE',
        operation: 'UPDATE'
      }
    },
    (params) => {
      const session = requirePermission('config.view')
      const tenantId = params?.tenantId || session.tenantId || 'eskinboots'
      return saveAssistantConfig({
        tenantId,
        provider: params?.provider,
        apiKey: params?.apiKey,
        groqApiKey: params?.groqApiKey,
        model: params?.model
      })
    }
  )

  registerModularIpcHandler<{
    tenantId?: string
    warehouseId?: string
    text: string
  }>(
    {
      channel: IPC_CHANNELS.assistant.askText,
      requireSession: true,
      warehouseFields: ['warehouseId']
    },
    (params) => {
      const session = requireAuth()
      const tenantId = params?.tenantId || session.tenantId || 'eskinboots'
      const warehouseId = params?.warehouseId || 'main'
      return runOmniAssistant({
        tenantId,
        warehouseId,
        userRole: session.role,
        userName: session.displayName || session.username,
        promptText: params?.text || ''
      })
    }
  )

  registerModularIpcHandler<{
    tenantId?: string
    warehouseId?: string
    audioBase64: string
    mimeType?: string
    promptText?: string
  }>(
    {
      channel: IPC_CHANNELS.assistant.askAudio,
      requireSession: true,
      warehouseFields: ['warehouseId']
    },
    (params) => {
      const session = requireAuth()
      const tenantId = params?.tenantId || session.tenantId || 'eskinboots'
      const warehouseId = params?.warehouseId || 'main'
      return runOmniAssistant({
        tenantId,
        warehouseId,
        userRole: session.role,
        userName: session.displayName || session.username,
        promptText: params?.promptText,
        audioBase64: params?.audioBase64 || '',
        audioMimeType: params?.mimeType || 'audio/webm'
      })
    }
  )
}
