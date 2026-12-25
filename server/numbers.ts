import { grizzlyService } from './grizzly.js';

/**
 * Single number provider entry point. All new orders use Grizzly SMS.
 */
export type NumberServerId = 'grizzly';

export const numberProvider = {
  getServers: () => grizzlyService.getServers(),
  getCountries: (_serverId: NumberServerId) => grizzlyService.getCountries(),
  getServices: (_serverId: NumberServerId, countryId: string) => grizzlyService.getServices(countryId),
  getPools: (_serverId: NumberServerId, countryId: string, service: string) => grizzlyService.getPools(countryId, service),
  getRealtimePrice: (_serverId: NumberServerId, countryId: string, service: string, poolCost?: number) => grizzlyService.getRealtimePrice(countryId, service, poolCost),
  purchaseNumber: (_serverId: NumberServerId, countryId: string, service: string, quotedProviderPrice?: number, poolCost?: number) => grizzlyService.purchaseNumber(countryId, service, quotedProviderPrice, poolCost),
  checkOtpStatus: (_serverId: NumberServerId, providerOrderId: string) => grizzlyService.checkOtpStatus(providerOrderId),
  cancelOrder: (_serverId: NumberServerId, providerOrderId: string) => grizzlyService.cancelOrder(providerOrderId),
  finishOrder: (_serverId: NumberServerId, providerOrderId: string) => grizzlyService.finishOrder(providerOrderId),
  getBalance: () => grizzlyService.getBalance()
};
