import type {
  BiometricApiContract,
  HrApiContract,
  LaundryApiContract,
  TanneryApiContract
} from '../../../../shared/types/contracts/operations.contract'

export interface IBiometricPersistenceRepository {
  profilesList: BiometricApiContract['profilesList']
  profileEnroll: BiometricApiContract['profileEnroll']
  profileToggle: BiometricApiContract['profileToggle']
  devicesList: BiometricApiContract['devicesList']
  deviceRevoke: BiometricApiContract['deviceRevoke']
  logsList: BiometricApiContract['logsList']
  clearLogs: BiometricApiContract['clearLogs']
  attendanceSummary: BiometricApiContract['attendanceSummary']
}

/**
 * Puertos segregados de persistencia para Lavandería, Tenería, RRHH y Biometría (DIP / ISP).
 */
export interface IOperationsRepository {
  readonly laundry: LaundryApiContract
  readonly tannery: TanneryApiContract
  readonly hr: HrApiContract
  readonly biometric: IBiometricPersistenceRepository
}
