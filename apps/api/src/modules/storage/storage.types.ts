export type MediaStorageProvider =
  | 'local'
  | 'minio'
  | 'rustfs'
  | 'gcs'
  | 'aws_s3'
  | 'cloudflare_r2'
  | 's3_custom';

export interface MediaStorageConfig {
  provider: MediaStorageProvider;
  endpoint?: string;
  region?: string;
  bucket?: string;
  forcePathStyle?: boolean;
  publicBaseUrl?: string;
  keyPrefix?: string;
  fallbackToLocal?: boolean;
  lastTestedAt?: string | null;
  lastTestStatus?: 'ok' | 'error' | null;
  lastTestMessage?: string | null;
  lastTestLatencyMs?: number | null;
}

export interface MediaStorageCredentials {
  accessKeyId: string;
  secretAccessKey: string;
}

export interface MediaStoragePreset {
  id: MediaStorageProvider;
  label: string;
  shortLabel: string;
  description: string;
  defaultEndpoint: string;
  defaultRegion: string;
  defaultForcePathStyle: boolean;
  requiresEndpoint: boolean;
  requiresCredentials: boolean;
  endpointPlaceholder: string;
  bucketPlaceholder: string;
  accessKeyLabel: string;
  secretKeyLabel: string;
  helpHint: string;
}

export const STORAGE_PROVIDER_PRESETS: MediaStoragePreset[] = [
  {
    id: 'minio',
    label: 'MinIO (Self-Hosted)',
    shortLabel: 'MinIO',
    description: 'Penyimpanan objek S3 lokal/VPS cepat & hemat biaya.',
    defaultEndpoint: 'http://crm-minio:9000',
    defaultRegion: 'us-east-1',
    defaultForcePathStyle: true,
    requiresEndpoint: true,
    requiresCredentials: true,
    endpointPlaceholder: 'http://crm-minio:9000',
    bucketPlaceholder: 'crm-media',
    accessKeyLabel: 'Access Key / Root User',
    secretKeyLabel: 'Secret Key / Root Password',
    helpHint: 'Untuk Docker VM yang sama gunakan http://crm-minio:9000. Aktifkan Force Path-Style.',
  },
  {
    id: 'rustfs',
    label: 'RustFS (S3-Compatible)',
    shortLabel: 'RustFS',
    description: 'Alternatif MinIO berkinerja tinggi berbasis Rust & protokol S3.',
    defaultEndpoint: 'http://rustfs:9000',
    defaultRegion: 'us-east-1',
    defaultForcePathStyle: true,
    requiresEndpoint: true,
    requiresCredentials: true,
    endpointPlaceholder: 'http://rustfs:9000',
    bucketPlaceholder: 'crm-media',
    accessKeyLabel: 'Access Key ID',
    secretKeyLabel: 'Secret Access Key',
    helpHint: 'Gunakan alamat API S3 RustFS (default port 9000) dengan Force Path-Style aktif.',
  },
  {
    id: 'gcs',
    label: 'Google Cloud Storage',
    shortLabel: 'Google GCS',
    description: 'Cloud storage enterprise dari Google melalui mode S3 HMAC.',
    defaultEndpoint: 'https://storage.googleapis.com',
    defaultRegion: 'auto',
    defaultForcePathStyle: true,
    requiresEndpoint: true,
    requiresCredentials: true,
    endpointPlaceholder: 'https://storage.googleapis.com',
    bucketPlaceholder: 'nama-bucket-gcs-anda',
    accessKeyLabel: 'HMAC Access Key',
    secretKeyLabel: 'HMAC Secret Key',
    helpHint:
      'Di Google Cloud Console → Cloud Storage → Settings → Interoperability, buat HMAC Key untuk Service Account yang punya akses Object Admin ke bucket.',
  },
  {
    id: 'cloudflare_r2',
    label: 'Cloudflare R2',
    shortLabel: 'Cloudflare R2',
    description: 'Object storage global tanpa biaya egress untuk media skala besar.',
    defaultEndpoint: '',
    defaultRegion: 'auto',
    defaultForcePathStyle: true,
    requiresEndpoint: true,
    requiresCredentials: true,
    endpointPlaceholder: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com',
    bucketPlaceholder: 'crm-media',
    accessKeyLabel: 'R2 Access Key ID',
    secretKeyLabel: 'R2 Secret Access Key',
    helpHint: 'Salin S3 API Endpoint dari dashboard Cloudflare R2 → Manage R2 API Tokens.',
  },
  {
    id: 'aws_s3',
    label: 'Amazon S3',
    shortLabel: 'AWS S3',
    description: 'Standar penyimpanan cloud dari Amazon Web Services.',
    defaultEndpoint: 'https://s3.ap-southeast-1.amazonaws.com',
    defaultRegion: 'ap-southeast-1',
    defaultForcePathStyle: false,
    requiresEndpoint: false,
    requiresCredentials: true,
    endpointPlaceholder: 'https://s3.ap-southeast-1.amazonaws.com',
    bucketPlaceholder: 'nama-bucket-s3-anda',
    accessKeyLabel: 'AWS Access Key ID',
    secretKeyLabel: 'AWS Secret Access Key',
    helpHint: 'Gunakan IAM user khusus dengan izin s3:PutObject, s3:GetObject, dan s3:DeleteObject.',
  },
  {
    id: 's3_custom',
    label: 'S3 Custom / Lainnya',
    shortLabel: 'S3 Custom',
    description: 'Wasabi, Backblaze B2, DigitalOcean Spaces, IDCloudHost, dll.',
    defaultEndpoint: '',
    defaultRegion: 'us-east-1',
    defaultForcePathStyle: true,
    requiresEndpoint: true,
    requiresCredentials: true,
    endpointPlaceholder: 'https://s3.provider-anda.com',
    bucketPlaceholder: 'crm-media',
    accessKeyLabel: 'Access Key ID',
    secretKeyLabel: 'Secret Access Key',
    helpHint: 'Masukkan endpoint API S3 dari penyedia hosting Anda. Pastikan bucket sudah dibuat.',
  },
  {
    id: 'local',
    label: 'Disk Lokal Server',
    shortLabel: 'Disk Lokal',
    description: 'Simpan langsung di folder server (uploads/). Paling sederhana.',
    defaultEndpoint: '',
    defaultRegion: '',
    defaultForcePathStyle: true,
    requiresEndpoint: false,
    requiresCredentials: false,
    endpointPlaceholder: '',
    bucketPlaceholder: '',
    accessKeyLabel: '',
    secretKeyLabel: '',
    helpHint: 'Tidak memerlukan kredensial eksternal. Pastikan folder uploads/ ikut ter-backup.',
  },
];

export interface MediaStoragePublicView {
  provider: MediaStorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  forcePathStyle: boolean;
  publicBaseUrl: string;
  keyPrefix: string;
  fallbackToLocal: boolean;
  hasCredentials: boolean;
  accessKeyMasked: string | null;
  lastTestedAt: string | null;
  lastTestStatus: 'ok' | 'error' | null;
  lastTestMessage: string | null;
  lastTestLatencyMs: number | null;
  updatedAt: string | null;
  envMinioDetected: boolean;
  envMinioEndpoint: string | null;
  envMinioBucket: string | null;
  presets: MediaStoragePreset[];
}

export interface MediaStorageTestResult {
  ok: boolean;
  provider: MediaStorageProvider;
  latencyMs: number;
  message: string;
  detail?: string;
}

export interface UpdateMediaStorageInput {
  provider: MediaStorageProvider;
  endpoint?: string;
  region?: string;
  bucket?: string;
  forcePathStyle?: boolean;
  publicBaseUrl?: string;
  keyPrefix?: string;
  fallbackToLocal?: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
  useEnvMinioCredentials?: boolean;
  clearCredentials?: boolean;
}
