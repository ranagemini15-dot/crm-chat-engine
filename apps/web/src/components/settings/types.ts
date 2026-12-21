export interface MeResponse {
  user: { fullName: string; email: string; role: string } | null;
  tenant: {
    name: string;
    shortId: string;
    timezone: string;
    apiKeyPrefix: string;
    quotas: Record<string, number>;
  } | null;
}

export interface TenantAiKeyItem {
  id: string;
  label: string;
  maskedKey: string;
  isActive: boolean;
  createdAt: string;
}

export interface BotToggleItem {
  botRole: string;
  displayName?: string | null;
  isActive: boolean;
}

export interface SettingsResponse {
  timezone: string;
  businessHours: {
    startHour: number;
    endHour: number;
    followUpDelayHours: number;
  };
  companyProfile?: {
    name: string;
    shortId: string;
    logoUrl: string;
    faviconUrl?: string;
    useLogoAsFavicon?: boolean;
    phone: string;
    address: string;
    website: string;
    escalationWaPhone?: string;
    salesWaPhone?: string;
  };
  platformBranding?: {
    appName: string;
    appLogoUrl: string;
    appFaviconUrl: string;
    useAppLogoAsFavicon: boolean;
    effectiveFaviconUrl: string | null;
    effectiveFaviconSource: string;
  };
  effectiveFavicon?: {
    url: string | null;
    source: string;
  };
  hasAiApiKey?: boolean;
  aiApiKeyMasked?: string | null;
  aiKeys?: TenantAiKeyItem[];
}

export interface QuotaUsageItem {
  key: string;
  label: string;
  used: number;
  limit: number;
}

export interface ErpTenantItem {
  db_id: number;
  db_code: string;
  db_database: string;
  db_active: string;
}

export interface ErpPartnerPreviewItem {
  partner_id: number;
  partner_code: string;
  name: string;
  phone: string | null;
  mobile_phone: string | null;
  customer_group: string | null;
  city: string | null;
  sales_person_code: string | null;
  sales_person_name: string | null;
}

export interface BriefingRecipientItem {
  id: string;
  fullName: string;
  email: string;
  role: string;
  whatsappPhone: string | null;
  briefingRole: 'manager' | 'spv' | 'sales' | 'none';
  erpSalesPersonCode: string | null;
  briefingOptIn: boolean;
}

export interface BotDirectiveItem {
  id: string;
  directiveDate: string;
  botRole: string;
  directiveText: string;
  status: string;
  expiresAt: string;
}

export interface BriefingHistoryItem {
  id: string;
  briefingDate: string;
  recipientName: string;
  recipientRole: string;
  deliveryStatus: string;
  sentAt: string | null;
  errorReason: string | null;
}
