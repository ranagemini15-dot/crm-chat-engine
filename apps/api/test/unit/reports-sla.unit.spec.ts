import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateBusinessSeconds,
  isWithinBusinessHours,
  normalizeTenantSlaConfig,
  summarizeBusinessHoursLabel,
  type TenantSlaConfig,
} from '@crm/shared';

function makeWibConfig(overrides: Partial<TenantSlaConfig> = {}): TenantSlaConfig {
  return normalizeTenantSlaConfig({
    mode: 'business_hours',
    timezone: 'Asia/Jakarta',
    frtTargetMinutes: 15,
    artTargetMinutes: 10,
    resolutionTargetMinutes: 240,
    schedule: {
      mon: { active: true, start: '08:00', end: '17:00' },
      tue: { active: true, start: '08:00', end: '17:00' },
      wed: { active: true, start: '08:00', end: '17:00' },
      thu: { active: true, start: '08:00', end: '17:00' },
      fri: { active: true, start: '08:00', end: '17:00' },
      sat: { active: false, start: '08:00', end: '13:00' },
      sun: { active: false, start: '08:00', end: '17:00' },
    },
    holidays: [],
    ...overrides,
  });
}

describe('Business Hours SLA Engine', () => {
  it('1. Pesan masuk 23:00 WIB dan dibalas 08:05 WIB esok hari -> tepat 300 detik (5 menit)', () => {
    const cfg = makeWibConfig();
    // 2026-06-15 (Senin) 23:00 WIB = 2026-06-15T16:00:00Z
    // 2026-06-16 (Selasa) 08:05 WIB = 2026-06-16T01:05:00Z
    const start = new Date('2026-06-15T16:00:00Z');
    const end = new Date('2026-06-16T01:05:00Z');
    const elapsed = calculateBusinessSeconds(start, end, cfg);
    assert.equal(elapsed, 300);
    assert.equal(elapsed <= cfg.frtTargetMinutes * 60, true);
  });

  it('2. Pesan masuk dalam jam kerja (10:15 WIB -> 10:27 WIB) -> 720 detik (12 menit)', () => {
    const cfg = makeWibConfig();
    const start = new Date('2026-06-16T03:15:00Z');
    const end = new Date('2026-06-16T03:27:00Z');
    assert.equal(calculateBusinessSeconds(start, end, cfg), 720);
    assert.equal(isWithinBusinessHours(start, cfg), true);
  });

  it('3. Pesan masuk lintas tutup kantor (16:50 WIB -> esok 08:10 WIB) -> 1200 detik (20 menit)', () => {
    const cfg = makeWibConfig();
    // 2026-06-16 16:50 WIB = 09:50Z; 2026-06-17 08:10 WIB = 01:10Z
    const start = new Date('2026-06-16T09:50:00Z');
    const end = new Date('2026-06-17T01:10:00Z');
    assert.equal(calculateBusinessSeconds(start, end, cfg), 1200);
  });

  it('4. Pesan masuk Sabtu sore / Minggu nonaktif -> dibalas Senin 08:08 WIB -> 480 detik (8 menit)', () => {
    const cfg = makeWibConfig();
    // 2026-06-20 (Sabtu) 15:00 WIB = 08:00Z
    // 2026-06-22 (Senin) 08:08 WIB = 01:08Z
    const start = new Date('2026-06-20T08:00:00Z');
    const end = new Date('2026-06-22T01:08:00Z');
    assert.equal(calculateBusinessSeconds(start, end, cfg), 480);
    assert.equal(isWithinBusinessHours(start, cfg), false);
  });

  it('5. Pesan masuk pada hari libur nasional (2026-08-17) berhenti penuh hingga esok hari kerja', () => {
    const cfg = makeWibConfig({ holidays: ['2026-08-17'] });
    // 2026-08-17 (Senin, libur) 09:00 WIB = 02:00Z
    // 2026-08-18 (Selasa) 08:12 WIB = 01:12Z
    const start = new Date('2026-08-17T02:00:00Z');
    const end = new Date('2026-08-18T01:12:00Z');
    assert.equal(isWithinBusinessHours(start, cfg), false);
    assert.equal(calculateBusinessSeconds(start, end, cfg), 720);
  });

  it('6. Mode 24_7 menghitung selisih wall-clock penuh', () => {
    const cfg = makeWibConfig({ mode: '24_7' });
    const start = new Date('2026-06-15T16:00:00Z');
    const end = new Date('2026-06-16T01:05:00Z');
    // 9 jam 5 menit = 545 * 60 = 32700 detik
    assert.equal(calculateBusinessSeconds(start, end, cfg), 32700);
    assert.equal(summarizeBusinessHoursLabel(cfg), '24/7 Non-Stop');
  });

  it('7. Timezone WITA (Asia/Makassar, UTC+8) & WIT (Asia/Jayapura, UTC+9) mengikuti zona waktu tenant', () => {
    const witaCfg = makeWibConfig({ timezone: 'Asia/Makassar' });
    // 08:00 WITA = 00:00Z; pesan masuk 23:30 WITA (15:30Z), balas 08:15 WITA (00:15Z) -> 900s (15 mnt)
    const startWita = new Date('2026-06-15T15:30:00Z');
    const endWita = new Date('2026-06-16T00:15:00Z');
    assert.equal(calculateBusinessSeconds(startWita, endWita, witaCfg), 900);

    const witCfg = makeWibConfig({ timezone: 'Asia/Jayapura' });
    // 08:00 WIT = 23:00Z hari sebelumnya; pesan masuk 07:30 WIT (22:30Z), balas 08:04 WIT (23:04Z) -> 240s (4 mnt)
    const startWit = new Date('2026-06-15T22:30:00Z');
    const endWit = new Date('2026-06-15T23:04:00Z');
    assert.equal(calculateBusinessSeconds(startWit, endWit, witCfg), 240);
  });

  it('8. Kompatibilitas legacy business_hours ({ startHour, endHour }) dan guard end <= start', () => {
    const legacy = normalizeTenantSlaConfig(null, { startHour: 9, endHour: 18 }, 'Asia/Jakarta');
    assert.equal(legacy.schedule.mon.start, '09:00');
    assert.equal(legacy.schedule.mon.end, '18:00');
    assert.equal(legacy.frtTargetMinutes, 15);
    assert.equal(
      calculateBusinessSeconds(new Date('2026-06-16T05:00:00Z'), new Date('2026-06-16T04:00:00Z'), legacy),
      0,
    );
  });
});
