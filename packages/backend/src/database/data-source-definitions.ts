// Single source of truth for the TypeORM entity and migration registries.
// Both the app DataSource (database.module) and the migration CLI/pre-deploy
// runner (datasource.ts -> migrate.ts) import these, so boot and deploy apply
// the exact same migration set. Using an explicit array (not a dist glob) keeps
// stale compiled .js from deleted migrations out of the run (deleteOutDir is off).
import { AgentMessage } from '../entities/agent-message.entity';
import { ThinkerRequest } from '../entities/request.entity';
import { ApiKey } from '../entities/api-key.entity';
import { Tenant } from '../entities/tenant.entity';
import { Agent } from '../entities/agent.entity';
import { AgentApiKey } from '../entities/agent-api-key.entity';
import { NotificationRule } from '../entities/notification-rule.entity';
import { NotificationLog } from '../entities/notification-log.entity';
import { EmailProviderConfig } from '../entities/email-provider-config.entity';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { TierAssignment } from '../entities/tier-assignment.entity';
import { CustomProvider } from '../entities/custom-provider.entity';
import { VirtualModel } from '../entities/virtual-model.entity';
import { GlobalVirtualModel } from '../entities/global-virtual-model.entity';
import { BackfillState } from '../entities/backfill-state.entity';
import { InstanceSetting } from '../entities/instance-setting.entity';
import { InvalidKeyRequest } from '../entities/invalid-key-request.entity';
import { AgentModelParams } from '../entities/agent-model-params.entity';
import { PlaygroundRun } from '../entities/playground-run.entity';
import { PlaygroundColumn } from '../entities/playground-column.entity';
import { ReasoningContentCacheEntry } from '../entities/reasoning-content-cache-entry.entity';
import { AgentEnabledProvider } from '../entities/agent-enabled-provider.entity';
import { CliAuthCode } from '../entities/cli-auth-code.entity';
import { AgentUsageDaily } from '../entities/agent-usage-daily.entity';
import { OrganizationMember } from '../entities/organization-member.entity';
import { UserProfile } from '../entities/user-profile.entity';
import { StoredResponse } from '../entities/stored-response.entity';
import {
  GatewayConversation,
  GatewayConversationItem,
} from '../entities/gateway-conversation.entity';
import { GatewayFile } from '../entities/gateway-file.entity';
import { HarnessLogin } from '../entities/harness-login.entity';
import { AgentTrigger, Trigger, TriggerEvent, TriggerEventLog } from '../entities/trigger.entity';
import {
  ProxyAssignment,
  ProxyBinding,
  ProxyLog,
  ProxyProfile,
  ProxyProfileLine,
  ProxyServer,
  ProxyUsageDaily,
} from '../entities/proxy-server.entity';
import { TopologyPosition } from '../entities/topology-position.entity';
import { ProviderAttemptRecording } from '../entities/provider-attempt-recording.entity';
import { ProviderQuotaSnapshot } from '../entities/provider-quota-snapshot.entity';
import { AgentApiKeyIpPrefixList, IpPrefixList } from '../entities/ip-prefix-list.entity';
import { RenameWaitlistClaimsTable1800000000000 } from './migrations/1800000000000-RenameWaitlistClaimsTable';
import { ReclassifyPlanRequestLimitMessages1800100000000 } from './migrations/1800100000000-ReclassifyPlanRequestLimitMessages';
import { AddMessageErrorCode1800200000000 } from './migrations/1800200000000-AddMessageErrorCode';
import { DropUnusedAgentMessageIndexes1800300000000 } from './migrations/1800300000000-DropUnusedAgentMessageIndexes';
import { ExtendDashboardCoveringIndex1801200000000 } from './migrations/1801200000000-ExtendDashboardCoveringIndex';

import { AddTenantRequestUsage1801300000000 } from './migrations/1801300000000-AddTenantRequestUsage';
import { AddRequestRecordings1801300000000 } from './migrations/1801300000000-AddRequestRecordings';
import { MoveRecordingsToProviderAttempts1801400000000 } from './migrations/1801400000000-MoveRecordingsToProviderAttempts';
import { EnableRecordingForNewAgents1801500000000 } from './migrations/1801500000000-EnableRecordingForNewAgents';
import { DropLegacyAutofixRolloutColumns1801600000000 } from './migrations/1801600000000-DropLegacyAutofixRolloutColumns';
import { AddApiKeyExpiresAt1801700000000 } from './migrations/1801700000000-AddApiKeyExpiresAt';
import { CreateCliAuthCodes1801710000000 } from './migrations/1801710000000-CreateCliAuthCodes';
import { AddRequestApiMode1801720000000 } from './migrations/1801720000000-AddRequestApiMode';
import { AddCliAuthCodeChallenge1801730000000 } from './migrations/1801730000000-AddCliAuthCodeChallenge';
import { AddApiKeyAbsoluteExpiresAt1801740000000 } from './migrations/1801740000000-AddApiKeyAbsoluteExpiresAt';
import { AddAutofixConsentToInstallMetadata1801900000000 } from './migrations/1801900000000-AddAutofixConsentToInstallMetadata';
import { SlimTenantAgentModelIndex1802000000000 } from './migrations/1802000000000-SlimTenantAgentModelIndex';
import { AddCustomProviderAlias1802100000000 } from './migrations/1802100000000-AddCustomProviderAlias';
import { AddRequestsAutofixHealedIndex1802200000000 } from './migrations/1802200000000-AddRequestsAutofixHealedIndex';
import { TuneFactTableAutovacuum1802400000000 } from './migrations/1802400000000-TuneFactTableAutovacuum';
import { AddAgentMessagesUnlinkedIndex1802500000000 } from './migrations/1802500000000-AddAgentMessagesUnlinkedIndex';
import { AddAgentMessagesRecordingIndex1802600000000 } from './migrations/1802600000000-AddAgentMessagesRecordingIndex';
import { AddAgentMessagesAutofixAttemptIndex1802700000000 } from './migrations/1802700000000-AddAgentMessagesAutofixAttemptIndex';
import { AddAgentUsageDaily1802800000000 } from './migrations/1802800000000-AddAgentUsageDaily';
import { AddAgentMessagesDirectUsageIndex1802900000000 } from './migrations/1802900000000-AddAgentMessagesDirectUsageIndex';
import { CoverRequestsLogFilters1803000000000 } from './migrations/1803000000000-CoverRequestsLogFilters';
import { CoverHarnessRequestsIndex1803100000000 } from './migrations/1803100000000-CoverHarnessRequestsIndex';
import { DropBillingSchema1803200000000 } from './migrations/1803200000000-DropBillingSchema';
import { DropSaasFeatureSchema1803300000000 } from './migrations/1803300000000-DropSaasFeatureSchema';
import { DropAutofixSchema1803400000000 } from './migrations/1803400000000-DropAutofixSchema';
import { DropInstallMetadata1803500000000 } from './migrations/1803500000000-DropInstallMetadata';
import { RenameThinkerRoutingReasons1803600000000 } from './migrations/1803600000000-RenameThinkerRoutingReasons';
import { RenameReservedCustomProviderAliases1803610000000 } from './migrations/1803610000000-RenameReservedCustomProviderAliases';
import { RemapAutofixedStatus1803620000000 } from './migrations/1803620000000-RemapAutofixedStatus';
import { AddVirtualModels1803700000000 } from './migrations/1803700000000-AddVirtualModels';
import { AddOrganizations1803800000000 } from './migrations/1803800000000-AddOrganizations';
import { AddStreamWarmupMs1803900000000 } from './migrations/1803900000000-AddStreamWarmupMs';
import { AddAgentModelListing1804000000000 } from './migrations/1804000000000-AddAgentModelListing';
import { DropHeaderTiers1804100000000 } from './migrations/1804100000000-DropHeaderTiers';
import { AddRequestTimeline1804200000000 } from './migrations/1804200000000-AddRequestTimeline';
import { AddLogRetentionDays1804300000000 } from './migrations/1804300000000-AddLogRetentionDays';
import { AddEventTriggers1804400000000 } from './migrations/1804400000000-AddEventTriggers';
import { LocalServers1804500000000 } from './migrations/1804500000000-LocalServers';
import { DropTriggerKeyHint1804600000000 } from './migrations/1804600000000-DropTriggerKeyHint';
import { AddProxyServers1804700000000 } from './migrations/1804700000000-AddProxyServers';
import { AddProxyProfiles1804800000000 } from './migrations/1804800000000-AddProxyProfiles';
import { AddTopologyPositions1804900000000 } from './migrations/1804900000000-AddTopologyPositions';
import { RenameOpencodeZenToOpencode1805000000000 } from './migrations/1805000000000-RenameOpencodeZenToOpencode';
import { AddRequestHarnessSessions1805200000000 } from './migrations/1805200000000-AddRequestHarnessSessions';
import { RenameDefaultConnectionLabels1805300000000 } from './migrations/1805300000000-RenameDefaultConnectionLabels';
import { AddTenantProviderBaseUrl1805400000000 } from './migrations/1805400000000-AddTenantProviderBaseUrl';
import { AddServedProviderAndStreamIdle1805500000000 } from './migrations/1805500000000-AddServedProviderAndStreamIdle';
import { AddSystemEvents1805600000000 } from './migrations/1805600000000-AddSystemEvents';
import { AddProxyProfileLines1805700000000 } from './migrations/1805700000000-AddProxyProfileLines';
import { NotificationLogAlertType1805800000000 } from './migrations/1805800000000-NotificationLogAlertType';
import { DropOrphanLimitRules1805800000001 } from './migrations/1805800000001-DropOrphanLimitRules';
import { AllowPrivateDestination1805900000000 } from './migrations/1805900000000-AllowPrivateDestination';
import { AddTenantProviderUrlOverrides1806000000000 } from './migrations/1806000000000-AddTenantProviderUrlOverrides';
import { HarnessKeysAndIpPrefixes1806100000000 } from './migrations/1806100000000-HarnessKeysAndIpPrefixes';
import { AddProviderAttemptRecordings1806200000000 } from './migrations/1806200000000-AddProviderAttemptRecordings';
import { KeyIpRestriction1806300000000 } from './migrations/1806300000000-KeyIpRestriction';
import { TriggerAllowPrivateDestination1806400000000 } from './migrations/1806400000000-TriggerAllowPrivateDestination';
import { ParamFit1806500000000 } from './migrations/1806500000000-ParamFit';
import { SystemOneDecisionSupport1806600000000 } from './migrations/1806600000000-SystemOneDecisionSupport';
import { ProviderQuotaSnapshots1806700000000 } from './migrations/1806700000000-ProviderQuotaSnapshots';
import { CostEstimated1806800000000 } from './migrations/1806800000000-CostEstimated';
import { LimitWarningThresholds1806800000001 } from './migrations/1806800000001-LimitWarningThresholds';
import { AgentMessageTtft1806900000000 } from './migrations/1806900000000-AgentMessageTtft';
import { InstanceSettingsAndInvalidKeyLog1806900000001 } from './migrations/1806900000001-InstanceSettingsAndInvalidKeyLog';
import { ConnectionReconnectRequired1806900000002 } from './migrations/1806900000002-ConnectionReconnectRequired';
import { StreamLoopGuard1806900000003 } from './migrations/1806900000003-StreamLoopGuard';
import { ProviderAdminKey1807000000000 } from './migrations/1807000000000-ProviderAdminKey';
import { RemoveComplexityAndSpecificityRouting1807100000000 } from './migrations/1807100000000-RemoveComplexityAndSpecificityRouting';
import { GlobalVirtualModels1807200000000 } from './migrations/1807200000000-GlobalVirtualModels';
import { CustomProviderAuthHeader1807300000000 } from './migrations/1807300000000-CustomProviderAuthHeader';
import { GatewayState1807400000000 } from './migrations/1807400000000-GatewayState';
import { AgentHostedToolsPolicy1807500000000 } from './migrations/1807500000000-AgentHostedToolsPolicy';
import { HarnessLogin1807700000000 } from './migrations/1807700000000-HarnessLogin';
import { ProxyAssignmentServer1807800000000 } from './migrations/1807800000000-ProxyAssignmentServer';
import { TenantProviderUrlOverridesPrivate1807900000000 } from './migrations/1807900000000-TenantProviderUrlOverridesPrivate';
import { IncludeCancelledInAgentUsageDailyIndex1808000000000 } from './migrations/1808000000000-IncludeCancelledInAgentUsageDailyIndex';
import { TriggerEventsClaimId1808100000000 } from './migrations/1808100000000-TriggerEventsClaimId';
import { AddLogRetentionPartialIndexes1808200000000 } from './migrations/1808200000000-AddLogRetentionPartialIndexes';
import { TuneProviderAttemptRecordingsStorage1808300000000 } from './migrations/1808300000000-TuneProviderAttemptRecordingsStorage';
import { ProxyServerAllowPrivateDestination1808400000000 } from './migrations/1808400000000-ProxyServerAllowPrivateDestination';
import { InitialSchema1771464895790 } from './migrations/1771464895790-InitialSchema';
import { HashApiKeys1771500000000 } from './migrations/1771500000000-HashApiKeys';
import { ModelPricingImprovements1771600000000 } from './migrations/1771600000000-ModelPricingImprovements';
import { EmailProviderConfigs1771700000000 } from './migrations/1771700000000-EmailProviderConfigs';
import { AddNotificationEmailAndOptionalDomain1771800000000 } from './migrations/1771800000000-AddNotificationEmailAndOptionalDomain';
import { AddModelCapabilities1771600000000 } from './migrations/1771600000000-AddModelCapabilities';
import { AddRoutingTables1771700000000 } from './migrations/1771700000000-AddRoutingTables';
import { AddQualityScore1771800000000 } from './migrations/1771800000000-AddQualityScore';
import { SeedQualityScores1771800100000 } from './migrations/1771800100000-SeedQualityScores';
import { EncryptApiKeys1771900000000 } from './migrations/1771900000000-EncryptApiKeys';
import { MakeApiKeyNullable1772000000000 } from './migrations/1772000000000-MakeApiKeyNullable';
import { AddRoutingTier1772100000000 } from './migrations/1772100000000-AddRoutingTier';
import { AddLimitAction1772200000000 } from './migrations/1772200000000-AddLimitAction';
import { AddRoutingReason1772300000000 } from './migrations/1772300000000-AddRoutingReason';
import { AddAgentDisplayName1772400000000 } from './migrations/1772400000000-AddAgentDisplayName';
import { PerAgentRouting1772500000000 } from './migrations/1772500000000-PerAgentRouting';
import { AddCustomProviders1772668898071 } from './migrations/1772668898071-AddCustomProviders';
import { NullablePricing1772682112419 } from './migrations/1772682112419-NullablePricing';
import { AddPerformanceIndexes1772843035514 } from './migrations/1772843035514-AddPerformanceIndexes';
import { AddProviderAuthType1772900000000 } from './migrations/1772900000000-AddProviderAuthType';
import { AddDashboardIndexes1772905146384 } from './migrations/1772905146384-AddDashboardIndexes';
import { AddFallbacks1772905260464 } from './migrations/1772905260464-AddFallbacks';
import { AddModelDisplayName1772920000000 } from './migrations/1772920000000-AddModelDisplayName';
import { DropRedundantIndexes1772940000000 } from './migrations/1772940000000-DropRedundantIndexes';
import { BackfillTenantId1772948502780 } from './migrations/1772948502780-BackfillTenantId';
import { DropUnusedIndexes1772960000000 } from './migrations/1772960000000-DropUnusedIndexes';
import { PurgeNonCuratedModels1772960000000 } from './migrations/1772960000000-PurgeNonCuratedModels';
import { ExpandProviderUniqueKey1773000000000 } from './migrations/1773000000000-ExpandProviderUniqueKey';
import { AddOverrideAuthType1773100000000 } from './migrations/1773100000000-AddOverrideAuthType';
import { AddMessageAuthType1773200000000 } from './migrations/1773200000000-AddMessageAuthType';
import { AddModelsAgentIndex1773202787708 } from './migrations/1773202787708-AddModelsAgentIndex';
import { AddEmailProviderKeyPrefix1773300000000 } from './migrations/1773300000000-AddEmailProviderKeyPrefix';
import { AddProviderModelCache1773400000000 } from './migrations/1773400000000-AddProviderModelCache';
import { DropModelPricingTables1773500000000 } from './migrations/1773500000000-DropModelPricingTables';
import { AddOverrideProvider1773600000000 } from './migrations/1773600000000-AddOverrideProvider';
import { AddProviderRegion1773650000000 } from './migrations/1773650000000-AddProviderRegion';
import { DropSecurityEventTable1773700000000 } from './migrations/1773700000000-DropSecurityEventTable';
import { FixNegativeCosts1773800000000 } from './migrations/1773800000000-FixNegativeCosts';
import { AddKeyPrefixIndex1773900000000 } from './migrations/1773900000000-AddKeyPrefixIndex';
import { WidenKeyHashColumn1774000000000 } from './migrations/1774000000000-WidenKeyHashColumn';
import { WidenApiKeyColumn1774896789000 } from './migrations/1774896789000-WidenApiKeyColumn';
import { AddErrorHttpStatus1775000000000 } from './migrations/1775000000000-AddErrorHttpStatus';
import { AddAgentType1775100000000 } from './migrations/1775100000000-AddAgentType';
import { AddSpecificityAssignments1775200000000 } from './migrations/1775200000000-AddSpecificityAssignments';
import { AddSpecificityCategory1775300000000 } from './migrations/1775300000000-AddSpecificityCategory';
import { AddCallerAttribution1775400000000 } from './migrations/1775400000000-AddCallerAttribution';
import { AddMessageProvider1775500000000 } from './migrations/1775500000000-AddMessageProvider';
import { AddMessageFeedback1775600000000 } from './migrations/1775600000000-AddMessageFeedback';
import { AddInstallMetadata1775700000000 } from './migrations/1775700000000-AddInstallMetadata';
import { CleanupOrphanedCustomProviderRefs1776679833383 } from './migrations/1776679833383-CleanupOrphanedCustomProviderRefs';
import { AddMessageRequestHeaders1776700000000 } from './migrations/1776700000000-AddMessageRequestHeaders';
import { AddHeaderTiers1776710000000 } from './migrations/1776710000000-AddHeaderTiers';
import { AddSpecificityMiscategorized1777000000000 } from './migrations/1777000000000-AddSpecificityMiscategorized';
import { AddComplexityRoutingFlag1777100000000 } from './migrations/1777100000000-AddComplexityRoutingFlag';
import { AddHeaderTierEnabled1777100000000 } from './migrations/1777100000000-AddHeaderTierEnabled';
import { AddCustomProviderApiKind1777200000000 } from './migrations/1777200000000-AddCustomProviderApiKind';
import { CanonicalizeTileProviderMessages1777200000000 } from './migrations/1777200000000-CanonicalizeTileProviderMessages';
import { BackfillLocalAuthType1777200000000 } from './migrations/1777200000000-BackfillLocalAuthType';
import { BackfillLocalCustomProviders1777300000000 } from './migrations/1777300000000-BackfillLocalCustomProviders';
import { DropComplexityRoutingFlag1780000000000 } from './migrations/1780000000000-DropComplexityRoutingFlag';
import { ReAddComplexityRoutingFlag1781000000000 } from './migrations/1781000000000-ReAddComplexityRoutingFlag';
import { RetuneSpecificityMiscategorizedIndex1782000000000 } from './migrations/1782000000000-RetuneSpecificityMiscategorizedIndex';
import { AddAgentSoftDelete1782200000000 } from './migrations/1782200000000-AddAgentSoftDelete';
import { AddModelRouteColumns1783000000000 } from './migrations/1783000000000-AddModelRouteColumns';
import { DropLegacyRoutingColumns1784000000000 } from './migrations/1784000000000-DropLegacyRoutingColumns';
import { AddParamDefaultsColumns1785000000000 } from './migrations/1785000000000-AddParamDefaultsColumns';
import { AddProviderKeyLabelAndPriority1785000000000 } from './migrations/1785000000000-AddProviderKeyLabelAndPriority';
import { AddProviderKeyLabelToAgentMessages1785100000000 } from './migrations/1785100000000-AddProviderKeyLabelToAgentMessages';
import { AddRequestParamsColumn1786000000000 } from './migrations/1786000000000-AddRequestParamsColumn';
import { AddAgentRecordMessages1786100000000 } from './migrations/1786100000000-AddAgentRecordMessages';
import { AddMessageRecordings1786200000000 } from './migrations/1786200000000-AddMessageRecordings';
import { DefaultRecordMessagesTrue1786300000000 } from './migrations/1786300000000-DefaultRecordMessagesTrue';
import { AddAgentModelParams1787000000000 } from './migrations/1787000000000-AddAgentModelParams';
import { AddBenchmarkHistory1788000000000 } from './migrations/1788000000000-AddBenchmarkHistory';
import { RenameBenchmarkToPlayground1789000000000 } from './migrations/1789000000000-RenameBenchmarkToPlayground';
import { AddOAuthPendingFlows1789100000000 } from './migrations/1789100000000-AddOAuthPendingFlows';
import { ScopeAgentModelParams1789200000000 } from './migrations/1789200000000-ScopeAgentModelParams';
import { EnableRecordMessagesForAll1789300000000 } from './migrations/1789300000000-EnableRecordMessagesForAll';
import { AddRoutingOutputControls1789300000000 } from './migrations/1789300000000-AddRoutingOutputControls';
import { AddAgentApiKeyPrefixActiveIndex1790000000000 } from './migrations/1790000000000-AddAgentApiKeyPrefixActiveIndex';
import { AddReasoningContentCache1790100000000 } from './migrations/1790100000000-AddReasoningContentCache';
import { AddDedupCompositeIndex1790200000000 } from './migrations/1790200000000-AddDedupCompositeIndex';
import { AddErrorsPartialIndex1790300000000 } from './migrations/1790300000000-AddErrorsPartialIndex';
import { DropRedundantAgentApiKeyPrefixIndex1790400000000 } from './migrations/1790400000000-DropRedundantAgentApiKeyPrefixIndex';
import { LiftProvidersToUserLevel1791000000000 } from './migrations/1791000000000-LiftProvidersToUserLevel';
import { LiftCustomProvidersToUserLevel1791200000000 } from './migrations/1791200000000-LiftCustomProvidersToUserLevel';
import { SeedPlaygroundAgents1791400000000 } from './migrations/1791400000000-SeedPlaygroundAgents';
import { DropProviderRateLimits1791600000000 } from './migrations/1791600000000-DropProviderRateLimits';
import { DropSavingsBaselineColumns1791700000000 } from './migrations/1791700000000-DropSavingsBaselineColumns';
import { RenameProviderAccessToEnabledProviders1791800000000 } from './migrations/1791800000000-RenameProviderAccessToEnabledProviders';
import { RenameIsSystemToIsPlayground1791900000000 } from './migrations/1791900000000-RenameIsSystemToIsPlayground';
import { AddUserProviderIdToAgentMessages1792000000000 } from './migrations/1792000000000-AddUserProviderIdToAgentMessages';
import { AddCustomProviderFkToUserProviders1792100000000 } from './migrations/1792100000000-AddCustomProviderFkToUserProviders';
import { TenantOwnerColumn1792400000000 } from './migrations/1792400000000-TenantOwnerColumn';
import { TenantProviders1792500000000 } from './migrations/1792500000000-TenantProviders';
import { TenantScopedConfigs1792600000000 } from './migrations/1792600000000-TenantScopedConfigs';
import { DropUserScopeFromRouting1792700000000 } from './migrations/1792700000000-DropUserScopeFromRouting';
import { AddBackfillStateTable1792800000000 } from './migrations/1792800000000-AddBackfillStateTable';
import { TuneAgentMessagesAutovacuum1792900000000 } from './migrations/1792900000000-TuneAgentMessagesAutovacuum';
import { AddTenantProviderValueIndex1793000000000 } from './migrations/1793000000000-AddTenantProviderValueIndex';
import { DropRedundantTenantAgentNameIndex1793100000000 } from './migrations/1793100000000-DropRedundantTenantAgentNameIndex';
import { AddDashboardCoveringIndex1793200000000 } from './migrations/1793200000000-AddDashboardCoveringIndex';
import { AddCrossTenantErrorTimestampIndex1795100000000 } from './migrations/1795100000000-AddCrossTenantErrorTimestampIndex';
import { RemoveMessageRecording1795000000000 } from './migrations/1795000000000-RemoveMessageRecording';
import { AddAutofixWaitlist1796000000000 } from './migrations/1796000000000-AddAutofixWaitlist';
import { AddPublicErrorPages1797000000000 } from './migrations/1797000000000-AddPublicErrorPages';
import { AddErrorClassification1798000000000 } from './migrations/1798000000000-AddErrorClassification';
import { AddTenantLimitOverrides1798100000000 } from './migrations/1798100000000-AddTenantLimitOverrides';
import { AddBillingEmailLogs1798200000000 } from './migrations/1798200000000-AddBillingEmailLogs';
import { AddBillingEmailPreferences1798300000000 } from './migrations/1798300000000-AddBillingEmailPreferences';
import { AddAutofixWaitlistSignups1799000000000 } from './migrations/1799000000000-AddAutofixWaitlistSignups';
import { AddAutofixAgentFlags1799000010000 } from './migrations/1799000010000-AddAutofixAgentFlags';
import { AddAutofixMessageFields1799000100000 } from './migrations/1799000100000-AddAutofixMessageFields';
import { AddAutofixPhoenixIds1799000200000 } from './migrations/1799000200000-AddAutofixPhoenixIds';
import { MakeAutofixEnabledNullable1799000300000 } from './migrations/1799000300000-MakeAutofixEnabledNullable';
import { AddAutofixAccessGrant1799000400000 } from './migrations/1799000400000-AddAutofixAccessGrant';
import { AddRequestsAndProviderAttempts1801000000000 } from './migrations/1801000000000-AddRequestsAndProviderAttempts';
import { AddProviderAttemptOrdering1801100000000 } from './migrations/1801100000000-AddProviderAttemptOrdering';

/**
 * Null/undefined in a high-level TypeORM `where` (find*, count*, exists*,
 * update, delete) throws. This is TypeORM 1.x's default; it is pinned here so
 * both DataSources share it and a missing tenant/agent id can never turn into
 * "no filter". Use IsNull() to match NULL.
 */
export const INVALID_WHERE_VALUES_BEHAVIOR = { null: 'throw', undefined: 'throw' } as const;

export const entities = [
  AgentMessage,
  ThinkerRequest,
  ApiKey,
  Tenant,
  Agent,
  AgentApiKey,
  NotificationRule,
  NotificationLog,
  EmailProviderConfig,
  TenantProvider,
  TierAssignment,
  CustomProvider,
  VirtualModel,
  GlobalVirtualModel,
  AgentModelParams,
  PlaygroundRun,
  PlaygroundColumn,
  ReasoningContentCacheEntry,
  AgentEnabledProvider,
  BackfillState,
  CliAuthCode,
  AgentUsageDaily,
  OrganizationMember,
  UserProfile,
  Trigger,
  AgentTrigger,
  TriggerEvent,
  TriggerEventLog,
  StoredResponse,
  GatewayConversation,
  GatewayConversationItem,
  GatewayFile,
  HarnessLogin,
  ProxyServer,
  ProxyBinding,
  ProxyProfile,
  ProxyProfileLine,
  ProxyAssignment,
  ProxyLog,
  ProxyUsageDaily,
  TopologyPosition,
  ProviderAttemptRecording,
  ProviderQuotaSnapshot,
  InstanceSetting,
  InvalidKeyRequest,
  IpPrefixList,
  AgentApiKeyIpPrefixList,
];

export const migrations = [
  InitialSchema1771464895790,
  HashApiKeys1771500000000,
  ModelPricingImprovements1771600000000,
  EmailProviderConfigs1771700000000,
  AddNotificationEmailAndOptionalDomain1771800000000,
  AddModelCapabilities1771600000000,
  AddRoutingTables1771700000000,
  AddQualityScore1771800000000,
  SeedQualityScores1771800100000,
  EncryptApiKeys1771900000000,
  MakeApiKeyNullable1772000000000,
  AddRoutingTier1772100000000,
  AddLimitAction1772200000000,
  AddRoutingReason1772300000000,
  AddAgentDisplayName1772400000000,
  PerAgentRouting1772500000000,
  AddCustomProviders1772668898071,
  NullablePricing1772682112419,
  AddPerformanceIndexes1772843035514,
  AddProviderAuthType1772900000000,
  AddDashboardIndexes1772905146384,
  AddFallbacks1772905260464,
  AddModelDisplayName1772920000000,
  DropRedundantIndexes1772940000000,
  BackfillTenantId1772948502780,
  DropUnusedIndexes1772960000000,
  PurgeNonCuratedModels1772960000000,
  ExpandProviderUniqueKey1773000000000,
  AddOverrideAuthType1773100000000,
  AddMessageAuthType1773200000000,
  AddModelsAgentIndex1773202787708,
  AddEmailProviderKeyPrefix1773300000000,
  AddProviderModelCache1773400000000,
  DropModelPricingTables1773500000000,
  AddOverrideProvider1773600000000,
  AddProviderRegion1773650000000,
  DropSecurityEventTable1773700000000,
  FixNegativeCosts1773800000000,
  AddKeyPrefixIndex1773900000000,
  WidenKeyHashColumn1774000000000,
  WidenApiKeyColumn1774896789000,
  AddErrorHttpStatus1775000000000,
  AddAgentType1775100000000,
  AddSpecificityAssignments1775200000000,
  AddSpecificityCategory1775300000000,
  AddCallerAttribution1775400000000,
  AddMessageProvider1775500000000,
  AddMessageFeedback1775600000000,
  AddInstallMetadata1775700000000,
  CleanupOrphanedCustomProviderRefs1776679833383,
  AddMessageRequestHeaders1776700000000,
  AddHeaderTiers1776710000000,
  AddSpecificityMiscategorized1777000000000,
  AddComplexityRoutingFlag1777100000000,
  AddHeaderTierEnabled1777100000000,
  AddCustomProviderApiKind1777200000000,
  CanonicalizeTileProviderMessages1777200000000,
  BackfillLocalAuthType1777200000000,
  BackfillLocalCustomProviders1777300000000,
  DropComplexityRoutingFlag1780000000000,
  ReAddComplexityRoutingFlag1781000000000,
  RetuneSpecificityMiscategorizedIndex1782000000000,
  AddAgentSoftDelete1782200000000,
  AddModelRouteColumns1783000000000,
  DropLegacyRoutingColumns1784000000000,
  AddParamDefaultsColumns1785000000000,
  AddProviderKeyLabelAndPriority1785000000000,
  AddProviderKeyLabelToAgentMessages1785100000000,
  AddRequestParamsColumn1786000000000,
  AddAgentRecordMessages1786100000000,
  AddMessageRecordings1786200000000,
  DefaultRecordMessagesTrue1786300000000,
  AddAgentModelParams1787000000000,
  AddBenchmarkHistory1788000000000,
  RenameBenchmarkToPlayground1789000000000,
  AddOAuthPendingFlows1789100000000,
  ScopeAgentModelParams1789200000000,
  EnableRecordMessagesForAll1789300000000,
  AddRoutingOutputControls1789300000000,
  AddAgentApiKeyPrefixActiveIndex1790000000000,
  AddReasoningContentCache1790100000000,
  AddDedupCompositeIndex1790200000000,
  AddErrorsPartialIndex1790300000000,
  DropRedundantAgentApiKeyPrefixIndex1790400000000,
  LiftProvidersToUserLevel1791000000000,
  LiftCustomProvidersToUserLevel1791200000000,
  SeedPlaygroundAgents1791400000000,
  DropProviderRateLimits1791600000000,
  DropSavingsBaselineColumns1791700000000,
  RenameProviderAccessToEnabledProviders1791800000000,
  RenameIsSystemToIsPlayground1791900000000,
  AddUserProviderIdToAgentMessages1792000000000,
  AddCustomProviderFkToUserProviders1792100000000,
  TenantOwnerColumn1792400000000,
  TenantProviders1792500000000,
  TenantScopedConfigs1792600000000,
  DropUserScopeFromRouting1792700000000,
  AddBackfillStateTable1792800000000,
  TuneAgentMessagesAutovacuum1792900000000,
  AddTenantProviderValueIndex1793000000000,
  DropRedundantTenantAgentNameIndex1793100000000,
  AddDashboardCoveringIndex1793200000000,
  RemoveMessageRecording1795000000000,
  AddCrossTenantErrorTimestampIndex1795100000000,
  AddAutofixWaitlist1796000000000,
  AddPublicErrorPages1797000000000,
  AddErrorClassification1798000000000,
  AddTenantLimitOverrides1798100000000,
  AddBillingEmailLogs1798200000000,
  AddBillingEmailPreferences1798300000000,
  AddAutofixWaitlistSignups1799000000000,
  AddAutofixAgentFlags1799000010000,
  AddAutofixMessageFields1799000100000,
  AddAutofixPhoenixIds1799000200000,
  MakeAutofixEnabledNullable1799000300000,
  AddAutofixAccessGrant1799000400000,
  RenameWaitlistClaimsTable1800000000000,
  ReclassifyPlanRequestLimitMessages1800100000000,
  AddMessageErrorCode1800200000000,
  DropUnusedAgentMessageIndexes1800300000000,
  AddRequestsAndProviderAttempts1801000000000,
  AddProviderAttemptOrdering1801100000000,
  ExtendDashboardCoveringIndex1801200000000,

  AddTenantRequestUsage1801300000000,
  AddRequestRecordings1801300000000,
  MoveRecordingsToProviderAttempts1801400000000,
  EnableRecordingForNewAgents1801500000000,
  DropLegacyAutofixRolloutColumns1801600000000,
  AddApiKeyExpiresAt1801700000000,
  CreateCliAuthCodes1801710000000,
  AddRequestApiMode1801720000000,
  AddCliAuthCodeChallenge1801730000000,
  AddApiKeyAbsoluteExpiresAt1801740000000,
  AddAutofixConsentToInstallMetadata1801900000000,
  SlimTenantAgentModelIndex1802000000000,
  AddCustomProviderAlias1802100000000,
  AddRequestsAutofixHealedIndex1802200000000,
  TuneFactTableAutovacuum1802400000000,
  AddAgentMessagesUnlinkedIndex1802500000000,
  AddAgentMessagesRecordingIndex1802600000000,
  AddAgentMessagesAutofixAttemptIndex1802700000000,
  AddAgentUsageDaily1802800000000,
  AddAgentMessagesDirectUsageIndex1802900000000,
  CoverRequestsLogFilters1803000000000,
  CoverHarnessRequestsIndex1803100000000,
  DropBillingSchema1803200000000,
  DropSaasFeatureSchema1803300000000,
  DropAutofixSchema1803400000000,
  DropInstallMetadata1803500000000,
  RenameThinkerRoutingReasons1803600000000,
  RenameReservedCustomProviderAliases1803610000000,
  RemapAutofixedStatus1803620000000,
  AddVirtualModels1803700000000,
  AddOrganizations1803800000000,
  AddStreamWarmupMs1803900000000,
  AddAgentModelListing1804000000000,
  DropHeaderTiers1804100000000,
  AddRequestTimeline1804200000000,
  AddLogRetentionDays1804300000000,
  AddEventTriggers1804400000000,
  LocalServers1804500000000,
  DropTriggerKeyHint1804600000000,
  AddProxyServers1804700000000,
  AddProxyProfiles1804800000000,
  AddTopologyPositions1804900000000,
  RenameOpencodeZenToOpencode1805000000000,
  AddRequestHarnessSessions1805200000000,
  RenameDefaultConnectionLabels1805300000000,
  AddTenantProviderBaseUrl1805400000000,
  AddServedProviderAndStreamIdle1805500000000,
  AddSystemEvents1805600000000,
  AddProxyProfileLines1805700000000,
  NotificationLogAlertType1805800000000,
  DropOrphanLimitRules1805800000001,
  AllowPrivateDestination1805900000000,
  AddTenantProviderUrlOverrides1806000000000,
  HarnessKeysAndIpPrefixes1806100000000,
  AddProviderAttemptRecordings1806200000000,
  KeyIpRestriction1806300000000,
  TriggerAllowPrivateDestination1806400000000,
  ParamFit1806500000000,
  SystemOneDecisionSupport1806600000000,
  ProviderQuotaSnapshots1806700000000,
  CostEstimated1806800000000,
  LimitWarningThresholds1806800000001,
  AgentMessageTtft1806900000000,
  InstanceSettingsAndInvalidKeyLog1806900000001,
  ConnectionReconnectRequired1806900000002,
  StreamLoopGuard1806900000003,
  ProviderAdminKey1807000000000,
  RemoveComplexityAndSpecificityRouting1807100000000,
  GlobalVirtualModels1807200000000,
  CustomProviderAuthHeader1807300000000,
  GatewayState1807400000000,
  AgentHostedToolsPolicy1807500000000,
  HarnessLogin1807700000000,
  ProxyAssignmentServer1807800000000,
  TenantProviderUrlOverridesPrivate1807900000000,
  IncludeCancelledInAgentUsageDailyIndex1808000000000,
  TriggerEventsClaimId1808100000000,
  AddLogRetentionPartialIndexes1808200000000,
  TuneProviderAttemptRecordingsStorage1808300000000,
  ProxyServerAllowPrivateDestination1808400000000,
];
