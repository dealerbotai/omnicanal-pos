import type {
  AuditApiContract,
  AuthUserInput,
  CompanyDynamicConfig,
  SaveCompanyDynamicConfigInput,
  SaveTenantLicenseInput,
  TenantLicenseInfo
} from '../../../../shared/types/contracts/platform.contract'

export interface SystemHomeStats {
  products: number
  units: number
  lowStock: number
  salesToday: number
  salesTodayTotal: number
  pendingSync: number
}

/**
 * Puertos segregados de persistencia para Plataforma, Seguridad, Licencias, Sync y Configuración (DIP / ISP).
 */
export interface IPlatformRepository {
  readonly users: {
    list: (params: { tenantId: string }) => Promise<any[]>
    save: (params: AuthUserInput) => Promise<any>
  }
  readonly licenses: {
    list: () => Promise<TenantLicenseInfo[]>
    save: (input: SaveTenantLicenseInput) => Promise<TenantLicenseInfo>
    delete: (tenantId: string) => Promise<{ ok: boolean }>
  }
  readonly audit: AuditApiContract
  readonly sync: {
    queueSize: (params: { tenantId: string }) => Promise<number>
    getLocalStatus: (params: { tenantId: string }) => Promise<Record<string, any>>
    runLocalFlush: (params: { tenantId: string }) => Promise<{ processed: number }>
  }
  readonly system: {
    getStats: (tenantId: string) => Promise<SystemHomeStats>
    getCompanyConfig: (tenantId: string) => Promise<CompanyDynamicConfig>
    saveCompanyConfig: (params: SaveCompanyDynamicConfigInput & { tenantId: string }) => Promise<CompanyDynamicConfig>
  }
}
