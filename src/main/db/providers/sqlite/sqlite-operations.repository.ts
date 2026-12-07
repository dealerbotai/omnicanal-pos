import type { IOperationsRepository } from '../../../core/persistence/ports/operations.repository.port'
import type {
  LaundryMachine,
  LaundryRental
} from '../../../../shared/types/contracts/operations.contract'
import {
  clearBiometricLogs,
  enrollBiometricProfile,
  getAttendanceSummary,
  listBiometricDevices,
  listBiometricLogs,
  listBiometricProfiles,
  revokeBiometricDevice,
  toggleBiometricProfile
} from '../../repositories/biometric.repo'
import {
  deleteHrDepartment,
  deleteHrEmployee,
  deleteHrIncident,
  getHrEmployeeById,
  getHrStats,
  listHrDepartments,
  listHrEmployees,
  listHrIncidents,
  listHrPayrolls,
  saveHrDepartment,
  saveHrEmployee,
  saveHrIncident,
  saveHrPayroll,
  updateHrPayrollStatus
} from '../../repositories/hr.repo'
import { laundryRepo } from '../../repositories/laundry.repo'
import {
  approveTanneryVariance,
  createTanneryBatch,
  getTanneryBatch,
  getTanneryRecipe,
  getTanneryStats,
  listTanneryBatches,
  listTanneryChemicals,
  listTanneryRecipes,
  recordTanneryConsumptions,
  recordTanneryOutput,
  saveTanneryChemical,
  saveTanneryRecipe
} from '../../repositories/tannery.repo'

export class SqliteOperationsRepository implements IOperationsRepository {
  public readonly laundry: IOperationsRepository['laundry'] = {
    machinesList: async (params) => laundryRepo.listMachines(params) as unknown as LaundryMachine[],
    machinesGetById: async (params) =>
      laundryRepo.getMachineById(params) as unknown as LaundryMachine | null,
    machinesSave: async (params) => laundryRepo.saveMachine(params),
    machinesDelete: async (params) => laundryRepo.deleteMachine(params),
    rentalsList: async (params) => laundryRepo.listRentals(params) as unknown as LaundryRental[],
    rentalsGetById: async (params) =>
      laundryRepo.getRentalById(params) as unknown as LaundryRental | null,
    rentalsCreate: async (params) => laundryRepo.createRental(params),
    rentalsUpdateStatus: async (params) => laundryRepo.updateRentalStatus(params),
    servicesList: async (params) => laundryRepo.listServices(params),
    servicesSave: async (params) => laundryRepo.saveService(params),
    servicesDelete: async (params) => laundryRepo.deleteService(params),
    ordersList: async (params) => laundryRepo.listOrders(params),
    ordersGetById: async (params) => laundryRepo.getOrderById(params),
    ordersCreate: async (params) => laundryRepo.createOrder(params),
    ordersUpdateStatus: async (params) => laundryRepo.updateOrderStatus(params),
    stats: async (params) => laundryRepo.getLaundryStats(params),
    dashboard: async (params) => laundryRepo.getDetailedLaundryDashboard(params),
    reports: async (params) => laundryRepo.getLaundryReports(params),
    customersList: async (params) => laundryRepo.listLaundryCustomers(params),
    customerHistory: async (params) => laundryRepo.getLaundryCustomerHistory(params),
    customerSave: async (params) => laundryRepo.saveLaundryCustomer(params),
    suppliesList: async (params) => laundryRepo.listSupplies(params),
    suppliesSave: async (params) => laundryRepo.saveSupply(params),
    suppliesDelete: async (params) => laundryRepo.deleteSupply(params),
    suppliesSaleCreate: async (params) => laundryRepo.createSupplySale(params),
    suppliesSalesList: async (params) => laundryRepo.listSupplySales(params),
    startInStoreCycle: async (params) => laundryRepo.startInStoreCycle(params),
    finishInStoreCycle: async (params) => laundryRepo.finishInStoreCycle(params),
    ticketLookup: async (params) => laundryRepo.lookupTicketByBarcode(params),
    ticketsPayableList: async (params) => laundryRepo.listPayableTickets(params),
    ticketPay: async (params) => laundryRepo.payTicketByBarcode(params),
    ticketCancel: async (params) => laundryRepo.cancelTicket(params),
    itemCancel: async (params) => laundryRepo.cancelTicketItem(params),
    cancellationsList: async (params) => laundryRepo.listCancellations(params),
    ticketUpdatePaymentMethod: async (params) => laundryRepo.updateTicketPaymentMethod(params)
  }

  public readonly tannery: IOperationsRepository['tannery'] = {
    chemicalsList: async (params) => listTanneryChemicals(params),
    chemicalSave: async (input) => saveTanneryChemical(input),
    recipesList: async (params) => listTanneryRecipes(params),
    recipeGet: async (params) => getTanneryRecipe(params),
    recipeSave: async (input) => saveTanneryRecipe(input),
    batchesList: async (params) => listTanneryBatches(params),
    batchGet: async (params) => getTanneryBatch(params),
    batchCreate: async (input) => createTanneryBatch(input),
    batchRecordConsumptions: async (input) => recordTanneryConsumptions(input),
    batchApproveVariance: async (params) => approveTanneryVariance(params),
    batchRecordOutput: async (input) => recordTanneryOutput(input),
    stats: async (params) => getTanneryStats(params)
  }

  public readonly hr: IOperationsRepository['hr'] = {
    departmentsList: async (params) => listHrDepartments(params),
    departmentSave: async (params) => saveHrDepartment(params),
    departmentDelete: async (params) => deleteHrDepartment(params),
    employeesList: async (params) => listHrEmployees(params),
    employeeGetById: async (params) => getHrEmployeeById(params),
    employeeSave: async (params) => saveHrEmployee(params),
    employeeDelete: async (params) => deleteHrEmployee(params),
    incidentsList: async (params) => listHrIncidents(params),
    incidentSave: async (params) => saveHrIncident(params),
    incidentDelete: async (params) => deleteHrIncident(params),
    payrollsList: async (params) => listHrPayrolls(params),
    payrollSave: async (params) => saveHrPayroll(params),
    payrollUpdateStatus: async (params) => updateHrPayrollStatus(params),
    stats: async (params) => getHrStats(params)
  }

  public readonly biometric: IOperationsRepository['biometric'] = {
    profilesList: async (params) => listBiometricProfiles(params),
    profileEnroll: async (params) => enrollBiometricProfile(params),
    profileToggle: async (params) => toggleBiometricProfile(params),
    devicesList: async (params) => listBiometricDevices(params),
    deviceRevoke: async (params) => revokeBiometricDevice(params),
    logsList: async (params) => listBiometricLogs(params),
    clearLogs: async (params) => clearBiometricLogs(params),
    attendanceSummary: async (params) => getAttendanceSummary(params)
  }
}
