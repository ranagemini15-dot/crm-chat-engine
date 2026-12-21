export interface TenantItem {
  id: string;
  shortId: string;
  name: string;
  slug: string;
  timezone: string;
  quotas: {
    maxChannels?: number;
    dailyBroadcastLimit?: number;
    monthlyAiTokens?: number;
    monthlyExternalApiCalls?: number;
    logoUrl?: string;
  };
  isActive: boolean;
  createdAt: string;
  usersCount: number;
  channelsCount: number;
  connectedChannelsCount: number;
  contactsCount: number;
  planCode?: string | null;
  featureFlags?: Record<string, boolean>;
  logoUrl?: string | null;
  faviconUrl?: string | null;
  useLogoAsFavicon?: boolean;
}

export interface PlatformBrandingResponse {
  appName: string;
  appLogoUrl: string;
  appFaviconUrl: string;
  useAppLogoAsFavicon: boolean;
  effectiveFaviconUrl: string | null;
  effectiveFaviconSource: 'platform_logo' | 'platform_custom' | 'default' | string;
  updatedAt: string | null;
}

export interface ChannelMonitorItem {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  name: string;
  phoneNumber: string | null;
  engineType: string;
  status: string;
  instanceName: string;
  numberKey: string;
  createdAt: string;
}

export interface GlobalUserItem {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantShortId: string;
  fullName: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: string;
}

export interface PlatformPlanItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceMonthly: number;
  quotas: {
    maxChannels: number;
    dailyBroadcastLimit: number;
    monthlyAiTokens: number;
    monthlyExternalApiCalls: number;
  };
}

export interface SuperAdminOverview {
  totals: {
    totalTenants: number;
    activeTenants: number;
    totalChannels: number;
    onlineChannels: number;
    totalUsers: number;
    totalContacts: number;
  };
  infrastructure: {
    postgres: string;
    redis: string;
    evolution: string;
    minio?: string;
  };
  tenants: TenantItem[];
  channels: ChannelMonitorItem[];
  users: GlobalUserItem[];
  plans: PlatformPlanItem[];
}
