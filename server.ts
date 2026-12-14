import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchUserFromSupabase,
  fetchTeamMembersFromSupabase,
  createPointInSupabase,
  joinPointInSupabase,
  profileLoginInSupabase,
  updateRateSettingsInSupabase,
  fetchShiftsFromSupabase,
  savePlannedShiftToSupabase,
  saveActualShiftToSupabase,
  deleteShiftInSupabase,
  swapShiftInSupabase,
  generatePatternShiftsInSupabase,
  resetPlannedShiftsInSupabase,
  fetchTtkCardsFromSupabase,
  saveTtkCardToSupabase,
  saveTtkBatchToSupabase,
  deleteTtkCardInSupabase,
} from './src/services/supabaseService.ts';
import { GoogleGenAI, Type } from '@google/genai';
import { getCurrencyCode, getCurrencySymbol } from './src/lib/currency.ts';
import { getLocale, getTranslations, normalizeLanguage, type Language } from './src/lib/i18n.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

function resolveRequestLang(req: express.Request): Language {
  const queryLang = normalizeLanguage(req.query.lang);
  if (queryLang) return queryLang;
  const headerLang = normalizeLanguage(req.headers['accept-language']);
  if (headerLang) return headerLang;
  return 'ru';
}

// Helper to get Telegram user ID or username from header or query param
function getTgId(req: express.Request): string {
  const headerId = req.headers['x-telegram-user-id'] as string;
  if (headerId && headerId !== 'null' && headerId !== 'undefined' && headerId !== '') return headerId;
  const queryId = req.query.tg_id as string;
  if (queryId && queryId !== 'null' && queryId !== 'undefined' && queryId !== '') return queryId;
  return '';
}

// ---------------- API ROUTES (POWERED BY SUPABASE) ----------------

// Get current user and workplace status
app.get('/api/me', async (req, res) => {
  try {
    const tgId = getTgId(req);
    if (!tgId) {
      return res.json({ registered: false });
    }
    const user = await fetchUserFromSupabase(tgId);
    if (!user || !user.workplace_code) {
      return res.json({ registered: false, tg_id: tgId });
    }
    return res.json({ registered: true, user });
  } catch (error) {
    console.error('Error in /api/me:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/auth/logout', (_req, res) => {
  res.json({ success: true });
});

// Login into personal employee profile by username and 4-digit PIN
app.post('/api/auth/profile-login', async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const { username, pin_code, tg_id } = req.body;
    const identifier = username || tg_id;
    if (!identifier) {
      return res.status(400).json({ error: t.errors.enterLogin });
    }

    const result = await profileLoginInSupabase(identifier, pin_code || '');
    res.json({
      success: true,
      user: result.user,
      workplace: result.workplace,
    });
  } catch (error: any) {
    console.error('Error in /api/auth/profile-login:', error);
    res.status(400).json({ error: error.message || t.auth.telegramAuthError });
  }
});

// List team users for point
app.get('/api/users', async (req, res) => {
  try {
    const workplaceId = (req.query.workplace_id as string) || '';
    const users = await fetchTeamMembersFromSupabase(workplaceId);
    res.json({ users });
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// Create a new workplace point
app.post(['/api/workplaces/create', '/api/places/create'], async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const { name, pin_code, user_name, username, role_title, hourly_rate } = req.body;
    let tgId = getTgId(req) || req.body.tg_id;
    if (!tgId) {
      tgId = username || 'usr-' + Math.floor(1000 + Math.random() * 9000);
    }

    if (!name || !pin_code) {
      return res.status(400).json({ error: t.auth.workplaceAndPinRequired });
    }

    const cleanUsername = username ? username.trim() : (user_name ? user_name.trim() : 'user');
    const result = await createPointInSupabase({
      name,
      pin_code,
      user_name: user_name || t.common.employee,
      username: cleanUsername,
      role_title,
      hourly_rate,
      tg_id: tgId,
    });

    res.json({
      success: true,
      workplace: result.workplace,
      user: result.user,
      tg_id: result.user.tg_id,
    });
  } catch (error: any) {
    console.error('Error creating workplace in Supabase:', error);
    res.status(500).json({ error: error.message || t.errors.actionCreatePoint });
  }
});

// Join existing workplace point by code + pin
app.post(['/api/workplaces/join', '/api/places/join'], async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const { code, pin_code, user_name, username, role_title, hourly_rate } = req.body;
    let tgId = getTgId(req) || req.body.tg_id;
    if (!tgId) {
      tgId = username || 'usr-' + Math.floor(1000 + Math.random() * 9000);
    }

    if (!code || !pin_code) {
      return res.status(400).json({ error: t.auth.enterPointCodeAndPinError });
    }

    const cleanUsername = username ? username.trim() : (user_name ? user_name.trim() : 'user');
    const result = await joinPointInSupabase({
      code,
      pin_code,
      user_name: user_name || t.common.employee,
      username: cleanUsername,
      role_title,
      hourly_rate,
      tg_id: tgId,
    });

    res.json({
      success: true,
      workplace: result.workplace,
      user: result.user,
      tg_id: result.user.tg_id,
    });
  } catch (error: any) {
    console.error('Error joining workplace in Supabase:', error);
    res.status(400).json({ error: error.message || t.errors.actionJoinPoint });
  }
});

// Update personal rate settings
app.post('/api/user/rate-settings', async (req, res) => {
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const updated = await updateRateSettingsInSupabase(user.id, req.body);
    res.json({ success: true, user: updated });
  } catch (error: any) {
    console.error('Error updating rate settings:', error);
    res.status(500).json({ error: error.message || 'Failed to update rate settings' });
  }
});

// Update workplace settings
app.post(['/api/workplaces/:id/settings', '/api/places/:id/settings'], async (req, res) => {
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (user) {
      const updated = await updateRateSettingsInSupabase(user.id, { schedule_mode: req.body.schedule_mode });
      return res.json({ success: true, workplace: { schedule_mode: updated.schedule_mode } });
    }
    res.json({ success: true });
  } catch (error) {
    res.json({ success: true });
  }
});

// Get ACTUAL shifts (ФАКТ)
app.get('/api/shifts', async (req, res) => {
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (!user || !user.workplace_code) {
      return res.json({ shifts: [], stats: { totalEarned: 0, totalHours: 0, shiftsCount: 0 } });
    }

    const month = req.query.month as string;
    const result = await fetchShiftsFromSupabase({
      pointCode: user.workplace_code,
      month,
      userId: user.id,
      username: user.username,
    });

    res.json({
      shifts: result.myShifts,
      stats: result.stats,
    });
  } catch (error) {
    console.error('Error fetching shifts from Supabase:', error);
    res.status(500).json({ error: 'Failed to fetch shifts' });
  }
});

// Save or update ACTUAL shift (ФАКТ)
app.post('/api/shifts', async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (!user || !user.workplace_code) {
      return res.status(400).json({ error: t.errors.pointNotFound });
    }

    const { date, start_time, end_time, hourly_rate, tips, is_day_off } = req.body;
    const shift = await saveActualShiftToSupabase({
      point_code: user.workplace_code,
      user_id: user.id,
      username: user.username || user.name,
      date,
      start_time: start_time || '12:00',
      end_time: end_time || '00:00',
      hourly_rate: Number(hourly_rate) || user.hourly_rate || 350,
      tips: Number(tips) || 0,
      is_day_off: is_day_off ? 1 : 0,
      currency: req.body.currency || user.currency,
    });

    res.json({ success: true, shift });
  } catch (error: any) {
    console.error('Error saving actual shift in Supabase:', error);
    res.status(500).json({ error: error.message || t.errors.actionSaveShift });
  }
});

// Delete an ACTUAL shift
app.delete('/api/shifts/:id', async (req, res) => {
  try {
    await deleteShiftInSupabase(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete shift' });
  }
});

// Confirm planned shift into actual shift
app.post('/api/shifts/confirm-plan', async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (!user || !user.workplace_code) {
      return res.status(400).json({ error: t.errors.pointNotFound });
    }

    const { date, tips = 0 } = req.body;
    await saveActualShiftToSupabase({
      point_code: user.workplace_code,
      user_id: user.id,
      username: user.username || user.name,
      date,
      start_time: '12:00',
      end_time: '00:00',
      hourly_rate: user.hourly_rate || 350,
      tips: Number(tips) || 0,
      is_day_off: 0,
      currency: user.currency,
    });

    res.json({ success: true, message: date });
  } catch (error: any) {
    res.status(500).json({ error: error.message || t.errors.actionSaveShift });
  }
});

// Get PLANNED shifts
app.get('/api/planned-shifts', async (req, res) => {
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (!user || !user.workplace_code) {
      return res.json({ plannedShifts: [], planStats: { plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 } });
    }

    const month = req.query.month as string;
    const result = await fetchShiftsFromSupabase({
      pointCode: user.workplace_code,
      month,
      userId: user.id,
      username: user.username,
    });

    res.json({
      plannedShifts: result.plannedShifts,
      planStats: result.planStats,
    });
  } catch (error) {
    console.error('Error fetching planned shifts from Supabase:', error);
    res.status(500).json({ error: 'Failed to fetch planned shifts' });
  }
});

// Save or update PLANNED shift
app.post('/api/planned-shifts', async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (!user || !user.workplace_code) {
      return res.status(400).json({ error: t.errors.pointNotFound });
    }

    const { date, target_user_id, is_day_off, start_time, end_time, schedule_type } = req.body;
    const team = await fetchTeamMembersFromSupabase(user.workplace_code);
    const targetMember = team.find((m) => m.id === target_user_id) || user;

    const plannedShift = await savePlannedShiftToSupabase({
      point_code: user.workplace_code,
      user_id: targetMember.id,
      username: targetMember.username || targetMember.name,
      date,
      start_time: start_time || '12:00',
      end_time: end_time || '00:00',
      hourly_rate: targetMember.hourly_rate || user.hourly_rate || 350,
      schedule_type: schedule_type || 'weekly',
      is_day_off: is_day_off ? 1 : 0,
    });

    res.json({ success: true, plannedShift });
  } catch (error: any) {
    console.error('Error saving planned shift in Supabase:', error);
    res.status(500).json({ error: error.message || t.errors.actionSaveShift });
  }
});

// Delete a PLANNED shift
app.delete('/api/planned-shifts/:id', async (req, res) => {
  try {
    await deleteShiftInSupabase(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete planned shift' });
  }
});

// Generate cyclic pattern
app.post('/api/planned-shifts/generate-pattern', async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (!user || !user.workplace_code) {
      return res.status(400).json({ error: t.errors.pointNotFound });
    }

    const { target_user_id, pattern, start_date, day_in_cycle, target_month, start_time, end_time } = req.body;
    const team = await fetchTeamMembersFromSupabase(user.workplace_code);
    const targetMember = team.find((m) => m.id === target_user_id) || user;

    const count = await generatePatternShiftsInSupabase({
      point_code: user.workplace_code,
      target_user: targetMember,
      pattern: pattern || '2/2',
      start_date,
      day_in_cycle,
      target_month,
      start_time,
      end_time,
    });

    res.json({ success: true, count });
  } catch (error: any) {
    console.error('Error generating pattern in Supabase:', error);
    res.status(500).json({ error: error.message || t.errors.actionSaveShift });
  }
});

// Reset planned shifts for month
app.post('/api/planned-shifts/reset', async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const tgId = getTgId(req);
    const user = await fetchUserFromSupabase(tgId);
    if (!user || !user.workplace_code) {
      return res.status(400).json({ error: t.errors.pointNotFound });
    }

    const { month, target_user_id } = req.body;
    const team = await fetchTeamMembersFromSupabase(user.workplace_code);
    const targetMember = target_user_id ? team.find((m) => m.id === target_user_id) : undefined;

    await resetPlannedShiftsInSupabase({
      point_code: user.workplace_code,
      month,
      target_user_id,
      target_username: targetMember?.username,
    });

    res.json({ success: true });
  } catch (error: any) {
    console.error('Error resetting planned shifts in Supabase:', error);
    res.status(500).json({ error: error.message || t.errors.actionResetSchedule });
  }
});

// Shift swap exchange on PLANNED shifts (Биржа подмен)
app.post('/api/planned-shifts/:id/swap', async (req, res) => {
  const t = getTranslations(resolveRequestLang(req));
  try {
    const tgId = getTgId(req);
    const currentUser = await fetchUserFromSupabase(tgId);
    if (!currentUser) return res.status(403).json({ error: 'Unauthorized' });

    const { action } = req.body;
    await swapShiftInSupabase(req.params.id, action, {
      id: currentUser.id,
      username: currentUser.username || currentUser.name,
    });

    res.json({ success: true });
  } catch (error: any) {
    console.error('Error in planned shift swap in Supabase:', error);
    res.status(400).json({ error: error.message || t.errors.actionSwapTake });
  }
});

// Month summary text generator for copy/export
app.get('/api/report/summary', async (req, res) => {
  try {
    const tgId = getTgId(req);
    const month = (req.query.month as string) || new Date().toISOString().slice(0, 7);
    const user = await fetchUserFromSupabase(tgId);

    if (!user || !user.workplace_code) {
      return res.status(404).json({ error: 'User not found' });
    }

    const lang: Language =
      normalizeLanguage(req.query.lang) ||
      normalizeLanguage(user.language) ||
      resolveRequestLang(req);
    const t = getTranslations(lang);
    const locale = getLocale(lang);

    const { myShifts } = await fetchShiftsFromSupabase({
      pointCode: user.workplace_code,
      month,
      userId: user.id,
      username: user.username,
    });

    let totalHours = 0;
    let totalBaseEarned = 0;
    let totalPersonalSalesEarned = 0;
    let totalSharedSalesEarned = 0;
    let totalTips = 0;

    const [year, m] = month.split('-');
    const monthName = t.dates.monthsNominative[parseInt(m, 10) - 1] || month;

    const currencyCode = getCurrencyCode(user.currency);
    const sym = getCurrencySymbol(currencyCode);

    let text = `${t.report.titlePrefix} ${monthName.toUpperCase()} ${year}\n`;
    text += `${t.report.employeeLine} ${user.name} (${user.role_title})\n`;
    text += `${t.report.workplaceLine} ${user.workplace_name || t.common.point} [${user.workplace_code || '---'}]\n`;
    text += `${t.report.currencyLine} ${currencyCode} (${sym})\n`;
    text += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;

    myShifts.forEach((s) => {
      const d = s.date.split('-')[2];
      const shiftSym = getCurrencySymbol(s.currency || currencyCode);
      totalHours += s.hours_worked;
      const baseEarned = (s.base_earned !== undefined) ? s.base_earned : ((s.total_earned || 0) - (s.tips || 0));
      const personalEarned = s.personal_sales_earned || 0;
      const sharedEarned = s.shared_sales_earned || 0;

      totalBaseEarned += baseEarned;
      totalPersonalSalesEarned += personalEarned;
      totalSharedSalesEarned += sharedEarned;
      totalTips += s.tips || 0;

      text += `📅 ${d}.${m} | ${s.start_time} - ${s.end_time} (${s.hours_worked}${t.common.hoursShort}) → ${baseEarned.toLocaleString(locale)} ${shiftSym}`;
      if (personalEarned > 0) {
        text += ` + ${t.report.personalPctShort}: ${personalEarned.toLocaleString(locale)} ${shiftSym}`;
      }
      if (sharedEarned > 0) {
        text += ` + ${t.report.sharedPctShort}: ${sharedEarned.toLocaleString(locale)} ${shiftSym}`;
      }
      if (s.tips > 0) {
        text += ` + ${t.report.tipsShort}: ${s.tips.toLocaleString(locale)} ${shiftSym}`;
      }
      text += `\n`;
    });

    const grandTotal = totalBaseEarned + totalPersonalSalesEarned + totalSharedSalesEarned + totalTips;
    text += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
    text += `${t.report.totalShiftsLine} ${myShifts.length}\n`;
    text += `${t.report.totalHoursLine} ${totalHours.toFixed(1)} ${t.common.hoursShort}\n`;
    text += `${t.report.basePayLine} ${totalBaseEarned.toLocaleString(locale)} ${sym}\n`;
    if (totalPersonalSalesEarned > 0) {
      text += `${t.report.personalSalesLine} ${totalPersonalSalesEarned.toLocaleString(locale)} ${sym}\n`;
    }
    if (totalSharedSalesEarned > 0) {
      text += `${t.report.sharedSalesLine} ${totalSharedSalesEarned.toLocaleString(locale)} ${sym}\n`;
    }
    if (totalTips > 0) {
      text += `${t.report.tipsLine} ${totalTips.toLocaleString(locale)} ${sym}\n`;
    }
    text += `${t.report.grandTotalLine} ${grandTotal.toLocaleString(locale)} ${sym}\n`;
    text += `\n${t.report.footerLine}`;

    res.json({
      text,
      stats: {
        shiftsCount: myShifts.length,
        totalHours: Math.round(totalHours * 10) / 10,
        totalBaseEarned,
        totalPersonalSalesEarned,
        totalSharedSalesEarned,
        totalTips,
        grandTotal,
        currency: currencyCode,
      },
    });
  } catch (error) {
    console.error('Error generating summary:', error);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

const DEFAULT_GEMINI_SERVER_KEY =
  'AQ.Ab8RN6IQCMxI_hhCjy9ruTAteIL3ZVdMmnkWtJeOgXKY4CNVDA';
const DEFAULT_GEMINI_PROJECT_ID = '744363800848';
const DEFAULT_OPENROUTER_SERVER_KEY =
  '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';
const GEMINI_VISION_MODEL = 'gemini-3.5-flash-lite';

// Check if server-side AI keys are configured
app.get('/api/ttk/ai-status', (_req, res) => {
  const hasEnvKey = Boolean(
    process.env.GEMINI_API_KEY ||
      DEFAULT_GEMINI_SERVER_KEY ||
      process.env.OPENROUTER_API_KEY ||
      DEFAULT_OPENROUTER_SERVER_KEY
  );
  res.json({ hasEnvKey, projectId: process.env.GEMINI_PROJECT_ID || DEFAULT_GEMINI_PROJECT_ID });
});

// Fetch TTK cards for point
app.get('/api/ttk/cards', async (req, res) => {
  try {
    const pointCode = String(req.query.point_code || req.query.pointCode || '').trim();
    if (!pointCode) {
      return res.json({ cards: [], deletedDemoIds: [] });
    }
    const result = await fetchTtkCardsFromSupabase({ pointCode });
    res.json({ success: true, cards: result.cards, deletedDemoIds: result.deletedDemoIds });
  } catch (error: any) {
    console.error('Error in GET /api/ttk/cards:', error);
    res.status(500).json({ error: error?.message || 'Failed to fetch TTK cards' });
  }
});

// Save single or batch TTK cards
app.post('/api/ttk/cards', async (req, res) => {
  try {
    const pointCode = String(req.body.point_code || req.body.pointCode || '').trim();
    if (!pointCode) {
      return res.status(400).json({ error: 'Point code is required' });
    }
    const { card, cards, author_id, author_name } = req.body;
    if (Array.isArray(cards) && cards.length > 0) {
      const savedCards = await saveTtkBatchToSupabase({
        pointCode,
        cards,
        authorId: author_id,
        authorName: author_name,
      });
      return res.json({ success: true, cards: savedCards });
    }
    if (card && typeof card === 'object') {
      const savedCard = await saveTtkCardToSupabase({
        pointCode,
        card,
        authorId: author_id,
        authorName: author_name,
      });
      return res.json({ success: true, card: savedCard });
    }
    return res.status(400).json({ error: 'No card or cards provided' });
  } catch (error: any) {
    console.error('Error in POST /api/ttk/cards:', error);
    res.status(500).json({ error: error?.message || 'Failed to save TTK card' });
  }
});

// Delete TTK card
app.delete('/api/ttk/cards/:id', async (req, res) => {
  try {
    const cardId = req.params.id;
    const pointCode = String(req.query.point_code || req.query.pointCode || req.body.point_code || '').trim();
    if (!cardId || !pointCode) {
      return res.status(400).json({ error: 'cardId and point_code are required' });
    }
    await deleteTtkCardInSupabase({ cardId, pointCode });
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error in DELETE /api/ttk/cards/:id:', error);
    res.status(500).json({ error: error?.message || 'Failed to delete TTK card' });
  }
});

const TTK_SERVER_SYSTEM_PROMPT = `Ты технолог общепита. Извлеки из документа/таблицы/фото все ТТК (рецепты).
Верни СТРОГО валидный JSON-массив (без \`\`\`json, без рассуждений и лишнего текста):
[{"title":"Название (или \"\")","category":"Заготовки"|"Напитки"|"Блюда","subcategory":"Лимонады"|"Чай и кофе"|"Коктейли"|"","outputAmount":0,"outputUnit":"г"|"мл"|"л"|"шт"|"кг","ingredients":[{"name":"Продукт","amount":100,"unit":"г"|"мл"|"л"|"шт"|"кг"}],"instruction":"Технология приготовления (или \"\")"}]
Правила очистки:
1. Не добавляй в ingredients символы, тире, равно, звездочки и мусор ("=", "==", "ho =", "S", "EE pe nee", "---").
2. Каждый ингредиент — реальный продукт, число amount (иначе 0) и unit (г/мл/л/шт/кг).
3. Если title нечитаем — ставь "".
4. outputAmount бери только если выход явно указан, иначе 0.
5. В instruction только процесс приготовления/сборки, без строк ингредиентов.`;

const TEXT_FREE_MODELS = [
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'openrouter/free',
];

const VISION_FREE_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',
  'openrouter/free',
];

function extractMessageTextContent(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const obj = part as Record<string, unknown>;
          if (typeof obj.text === 'string') return obj.text;
          if (typeof obj.content === 'string') return obj.content;
          if (typeof obj.summary === 'string') return obj.summary;
        }
        return '';
      })
      .join('\n')
      .trim();
  }
  return '';
}

function tryExtractJsonString(rawText: string): string | null {
  let text = String(rawText || '')
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .trim();
  if (!text) return null;

  text = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    JSON.parse(text);
    return text;
  } catch {
    const firstBracket = text.indexOf('[');
    const lastBracket = text.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      const slice = text.slice(firstBracket, lastBracket + 1);
      try {
        JSON.parse(slice);
        return slice;
      } catch {
        // continue
      }
    }

    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = text.slice(firstBrace, lastBrace + 1);
      try {
        JSON.parse(slice);
        return slice;
      } catch {
        // continue
      }
    }
  }
  return null;
}

function extractValidJsonFromChoice(choice: any): string {
  const msg = choice?.message;
  if (!msg || typeof msg !== 'object') return '';

  const candidates = [
    extractMessageTextContent(msg.content),
    extractMessageTextContent(msg.reasoning),
    extractMessageTextContent(msg.reasoning_content),
    extractMessageTextContent(msg.reasoning_details),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const validJson = tryExtractJsonString(candidate);
    if (validJson) {
      return validJson;
    }
  }

  return '';
}

function parseDataUrlToInlineData(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  return {
    mimeType: match[1].trim() || 'image/jpeg',
    data: match[2].trim(),
  };
}

let geminiThinkingBudgetZeroSupported = true;

function extractValidJsonFromGeminiResponse(jsonBody: any): string {
  const parts = jsonBody?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';

  const nonThoughtText = parts
    .filter((p: any) => p && typeof p.text === 'string' && p.thought !== true)
    .map((p: any) => p.text)
    .join('\n')
    .trim();
  if (nonThoughtText) {
    const valid = tryExtractJsonString(nonThoughtText);
    if (valid) return valid;
  }

  return '';
}

function isOpenRouterDailyFreeLimitError(status: number, apiMessage: string): boolean {
  if (status !== 429) return false;
  return /free-models-per-day|per[- ]day|daily/i.test(apiMessage);
}

function combineTtkErrorDetails(geminiNote: string, fallbackNote?: string): string {
  const parts: string[] = [];
  if (geminiNote) parts.push(geminiNote);
  if (fallbackNote && fallbackNote !== geminiNote) {
    parts.push(`OpenRouter: ${fallbackNote}`);
  }
  return parts.join(' | ').trim();
}

// Server-side TTK parser: Gemini 3.5 Flash Lite primary for photos/scans + automatic OpenRouter :free fallback
app.post('/api/ttk/parse-file', async (req, res) => {
  const customHeaderKey = String(req.headers['x-custom-openrouter-key'] || '').trim();
  const customGeminiHeader = String(req.headers['x-custom-gemini-key'] || '').trim();
  const customProjectHeader = String(req.headers['x-goog-user-project'] || '').trim();
  const bodyKey = String(req.body.apiKey || '').trim();
  const bodyGeminiKey = String(req.body.geminiApiKey || '').trim();
  const bodyProjectId = String(req.body.geminiProjectId || '').trim();

  const rawProvidedKey = customGeminiHeader || bodyGeminiKey || customHeaderKey || bodyKey;
  const isProvidedOpenRouter = rawProvidedKey.startsWith('sk-or-');

  const envGeminiKey =
    process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.startsWith('__AIST')
      ? process.env.GEMINI_API_KEY
      : '';

  const geminiKey =
    (!isProvidedOpenRouter && rawProvidedKey ? rawProvidedKey : '') ||
    DEFAULT_GEMINI_SERVER_KEY ||
    envGeminiKey;

  const geminiProjectId =
    customProjectHeader ||
    bodyProjectId ||
    process.env.GEMINI_PROJECT_ID ||
    DEFAULT_GEMINI_PROJECT_ID;

  const openRouterKey =
    (isProvidedOpenRouter && rawProvidedKey ? rawProvidedKey : '') ||
    process.env.OPENROUTER_API_KEY ||
    DEFAULT_OPENROUTER_SERVER_KEY;

  if (!geminiKey && !openRouterKey) {
    return res.status(400).json({ error: 'NO_KEY' });
  }

  const { messages, imageUrl, imageUrls, fileText, channel } = req.body;
  if (!messages && !imageUrl && !Array.isArray(imageUrls) && !fileText) {
    return res.status(400).json({ error: 'EMPTY_PARTS' });
  }

  const startedAt = Date.now();
  const totalBudgetMs = 29000; // Fits strictly inside 30s client timeout

  try {
    const imgs: string[] = [];
    if (typeof imageUrl === 'string' && imageUrl.trim()) imgs.push(imageUrl.trim());
    if (Array.isArray(imageUrls)) {
      for (const u of imageUrls) {
        if (typeof u === 'string' && u.trim() && !imgs.includes(u.trim())) {
          imgs.push(u.trim());
        }
      }
    }

    const isVisionChannel = channel === 'vision' || imgs.length > 0;
    let textOutput: string | null = null;
    let lastError: any = null;
    let geminiErrorNote = '';

    // 1. Primary Channel for photos & scans: Gemini 3.5 Flash Lite with Project ID + x-goog-api-key
    if (geminiKey && isVisionChannel) {
      const geminiParts: any[] = [
        { text: fileText || 'Распознай технологические карты с изображения строго по JSON-схеме.' },
      ];
      for (const url of imgs) {
        const parsed = parseDataUrlToInlineData(url);
        if (parsed) {
          geminiParts.push({ inlineData: parsed });
        }
      }

      const geminiPhaseDeadline = startedAt + Math.min(18500, totalBudgetMs - 10500);
      let retries5xxLeft = 2;
      let useThinkingBudgetZero = geminiThinkingBudgetZeroSupported;
      let shouldPauseMs = 0;

      while (true) {
        if (shouldPauseMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, shouldPauseMs));
          shouldPauseMs = 0;
        }

        const remainingGeminiMs = geminiPhaseDeadline - Date.now();
        if (remainingGeminiMs <= 2500) {
          if (!geminiErrorNote) {
            geminiErrorNote = 'Gemini [504 Timeout]: недостаточно времени на повтор';
            lastError = { status: 504, name: 'TimeoutError', message: geminiErrorNote };
          }
          break;
        }

        const generationConfig: Record<string, unknown> = {
          responseMimeType: 'application/json',
          temperature: 0.1,
          maxOutputTokens: 8192,
        };
        if (useThinkingBudgetZero) {
          generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }

        const attemptTimeoutMs = Math.min(16500, remainingGeminiMs);
        try {
          const geminiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_VISION_MODEL}:generateContent?key=${encodeURIComponent(geminiKey)}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': geminiKey,
                'x-goog-user-project': geminiProjectId,
              },
              body: JSON.stringify({
                systemInstruction: {
                  parts: [{ text: TTK_SERVER_SYSTEM_PROMPT }],
                },
                contents: [
                  {
                    role: 'user',
                    parts: geminiParts,
                  },
                ],
                generationConfig,
              }),
              signal: AbortSignal.timeout(attemptTimeoutMs),
            }
          );

          let geminiJson: any = null;
          try {
            geminiJson = await geminiRes.json();
          } catch {
            geminiJson = null;
          }

          if (geminiRes.ok) {
            const extracted = extractValidJsonFromGeminiResponse(geminiJson);
            if (extracted) {
              textOutput = extracted;
              break;
            }
            const finishReason = geminiJson?.candidates?.[0]?.finishReason;
            geminiErrorNote =
              finishReason === 'MAX_TOKENS'
                ? 'Модель исчерпала лимит токенов при разборе фото — попробуйте кропнуть область техкарты или повторить'
                : finishReason
                ? `Gemini [200]: пустой ответ (${finishReason})`
                : 'Gemini [200]: пустой или невалидный JSON-ответ';
            lastError = { status: 502, message: geminiErrorNote };
            break;
          }

          const errStatus = geminiJson?.error?.status || '';
          const rawErrMsg = String(geminiJson?.error?.message || geminiRes.statusText || `HTTP ${geminiRes.status}`).trim();
          const shortErrMsg = rawErrMsg.length > 150 ? `${rawErrMsg.slice(0, 147)}...` : rawErrMsg;
          geminiErrorNote = `Gemini [${geminiRes.status}${errStatus ? ` ${errStatus}` : ''}]: ${shortErrMsg}`;
          lastError = {
            status: geminiRes.status === 429 || errStatus === 'RESOURCE_EXHAUSTED' ? 429 : geminiRes.status,
            message: geminiErrorNote,
          };

          if (geminiRes.status === 400 && useThinkingBudgetZero) {
            geminiThinkingBudgetZeroSupported = false;
            useThinkingBudgetZero = false;
            if (geminiPhaseDeadline - Date.now() > 2500) {
              console.log('Gemini 400 on thinkingBudget: 0, retrying with maxOutputTokens=8192 without thinkingConfig...');
              continue;
            }
          }

          const isRetryable5xx = [500, 502, 503].includes(geminiRes.status);
          if (isRetryable5xx && retries5xxLeft > 0 && geminiPhaseDeadline - Date.now() > 3800) {
            retries5xxLeft--;
            shouldPauseMs = 1200;
            console.log(`Gemini ${geminiRes.status}, быстрый повтор через 1.2с (осталось ${retries5xxLeft + 1})...`);
            continue;
          }

          console.log('Gemini vision fallback triggered:', geminiErrorNote);
          break;
        } catch (gemErr: any) {
          if (gemErr?.name === 'TimeoutError' || gemErr?.name === 'AbortError') {
            geminiErrorNote = 'Gemini [504 Timeout]: превышен таймаут ожидания';
            lastError = { status: 504, name: 'TimeoutError', message: geminiErrorNote };
            console.log('Gemini vision fallback triggered:', geminiErrorNote);
            break;
          }
          geminiErrorNote = `Gemini [Network]: ${gemErr?.message || 'Ошибка сети при обращении к Gemini'}`;
          lastError = { status: 502, message: geminiErrorNote };
          if (retries5xxLeft > 0 && geminiPhaseDeadline - Date.now() > 3800) {
            retries5xxLeft--;
            shouldPauseMs = 1200;
            console.log(`Gemini network error, быстрый повтор через 1.2с...`);
            continue;
          }
          console.log('Gemini vision fallback triggered:', geminiErrorNote);
          break;
        }
      }
    }

    // 2. Fallback Channel (or text channel): OpenRouter free models inside remaining 30s budget
    if (!textOutput && openRouterKey) {
      const modelSequence = isVisionChannel ? VISION_FREE_MODELS : TEXT_FREE_MODELS;
      const maxAttempts = modelSequence.length;
      let omitReasoningParam = false;
      let mergeSystemIntoUser = false;

      const userContent = isVisionChannel
        ? [
            { type: 'text', text: fileText || 'Извлеки технологические карты строго по JSON-схеме.' },
            ...imgs.map((url) => ({ type: 'image_url', image_url: { url } })),
          ]
        : fileText || 'Извлеки технологические карты строго по JSON-схеме.';

      const buildMessages = (inlineSystem: boolean) => {
        if (Array.isArray(messages)) return messages;
        if (!inlineSystem) {
          return [
            { role: 'system', content: TTK_SERVER_SYSTEM_PROMPT },
            { role: 'user', content: userContent },
          ];
        }
        if (typeof userContent === 'string') {
          return [{ role: 'user', content: `${TTK_SERVER_SYSTEM_PROMPT}\n\n${userContent}` }];
        }
        return [
          {
            role: 'user',
            content: [
              { type: 'text', text: `${TTK_SERVER_SYSTEM_PROMPT}\n\n${fileText || ''}` },
              ...imgs.map((url) => ({ type: 'image_url', image_url: { url } })),
            ],
          },
        ];
      };

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const elapsed = Date.now() - startedAt;
        const remainingMs = totalBudgetMs - elapsed;
        if (remainingMs <= 1200) {
          if (!lastError) {
            lastError = { status: 504, name: 'TimeoutError', message: 'Модель не ответила за 30 сек' };
          }
          break;
        }

        const modelName = modelSequence[attempt];

        try {
          if (attempt > 0) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }

          const timeAfterPause = totalBudgetMs - (Date.now() - startedAt);
          if (timeAfterPause <= 1000) {
            lastError = { status: 504, name: 'TimeoutError', message: 'Модель не ответила за 30 сек' };
            break;
          }

          const attemptTimeout = Math.min(isVisionChannel ? 11000 : 10000, timeAfterPause);

          const payload: Record<string, unknown> = {
            model: modelName,
            messages: buildMessages(mergeSystemIntoUser),
            max_tokens: 1800,
            temperature: 0.1,
          };
          if (!omitReasoningParam) {
            payload.reasoning = { effort: 'none', exclude: true };
          }

          const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${openRouterKey}`,
              'HTTP-Referer': 'https://chaspik.app',
              'X-Title': 'ChasPik TTK Import',
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(attemptTimeout),
          });

          let jsonBody: any = null;
          try {
            jsonBody = await response.json();
          } catch {
            jsonBody = null;
          }

          if (response.ok) {
            const choice = jsonBody?.choices?.[0];
            const extracted = extractValidJsonFromChoice(choice);

            if (extracted) {
              textOutput = extracted;
              break;
            }
            lastError = { status: 502, message: `Пустой или некорректный ответ от модели ${modelName}` };
          } else {
            const apiErrObj = jsonBody?.error;
            const apiMessage = String(apiErrObj?.message || `HTTP ${response.status}`);
            const status = response.status;

            if (status === 401 || status === 403 || /api key|unauthorized/i.test(apiMessage)) {
              return res.status(400).json({
                error: 'INVALID_API_KEY',
                detail: combineTtkErrorDetails(geminiErrorNote, `[${status}] ${apiMessage}`),
              });
            }

            if (isOpenRouterDailyFreeLimitError(status, apiMessage)) {
              return res.status(429).json({
                error: 'QUOTA_EXCEEDED',
                detail: `Дневной лимит бесплатных моделей OpenRouter исчерпан (429 free-models-per-day).${geminiErrorNote ? ` Основной канал: ${geminiErrorNote}` : ''}`,
              });
            }

            if (status === 400) {
              omitReasoningParam = true;
              mergeSystemIntoUser = true;
            }

            lastError = { status, message: `[${status}] ${apiMessage}` };
            if (
              ![400, 404, 408, 429, 500, 502, 503, 504].includes(status) &&
              !/rate limit|quota|not found|unavailable|bad request|timeout/i.test(apiMessage)
            ) {
              break;
            }
          }
        } catch (tryErr: any) {
          if (tryErr?.name === 'TimeoutError' || tryErr?.name === 'AbortError') {
            lastError = { status: 504, name: 'TimeoutError', message: `[504 Timeout] ${modelName}` };
            continue;
          }
          lastError = { status: 502, message: tryErr?.message || 'Ошибка сети OpenRouter' };
        }
      }
    }

    if (!textOutput) {
      const combinedDetail = combineTtkErrorDetails(geminiErrorNote, lastError?.message);
      if (lastError?.status === 504 || lastError?.name === 'TimeoutError') {
        return res.status(504).json({
          error: 'TIMEOUT',
          detail: combinedDetail || 'Модель не ответила за 30 сек',
        });
      }
      if (lastError?.status === 429) {
        return res.status(429).json({
          error: 'QUOTA_EXCEEDED',
          detail: combinedDetail || lastError.message,
        });
      }
      return res.status(500).json({
        error: 'API_ERROR',
        detail: combinedDetail || 'Не удалось получить ответ от ИИ',
      });
    }

    return res.json({ success: true, textOutput });
  } catch (err: any) {
    console.error('Error in /api/ttk/parse-file:', err);
    return res.status(500).json({ error: 'NETWORK_ERROR', detail: err.message });
  }
});

const ALLOWED_REVISION_UNITS = ['шт', 'л', 'мл', 'кг', 'г', 'бут', 'уп'] as const;

function normalizeRevisionUnitServer(raw?: unknown, itemName = ''): string {
  const cleaned =
    typeof raw === 'string'
      ? raw.trim().toLowerCase().replace(/\.$/, '')
      : '';
  if (cleaned) {
    if ((ALLOWED_REVISION_UNITS as readonly string[]).includes(cleaned)) return cleaned;
    if (['шт', 'штук', 'штука', 'штуки', 'ед', 'pcs', 'pc'].includes(cleaned)) return 'шт';
    if (['л', 'литр', 'литра', 'литров', 'l', 'ltr'].includes(cleaned)) return 'л';
    if (['мл', 'миллилитр', 'миллилитров', 'ml'].includes(cleaned)) return 'мл';
    if (['кг', 'килограмм', 'килограмма', 'килограммов', 'kg'].includes(cleaned)) return 'кг';
    if (['г', 'гр', 'грамм', 'грамма', 'граммов', 'g', 'gr'].includes(cleaned)) return 'г';
    if (['бут', 'бутылка', 'бутылок', 'бутылки', 'бт', 'btl'].includes(cleaned)) return 'бут';
    if (['уп', 'упак', 'упаковка', 'упаковок', 'пач', 'пачка', 'кор', 'коробка', 'pack'].includes(cleaned)) {
      return 'уп';
    }
  }
  const lowerName = itemName.toLowerCase();
  if (/(виски|вино|водка|ром|джин|текила|ликер|ликёр|коньяк|вермут|шампан|пиво|сидр|тоник|кола|швепс|спрайт|фанта|боржоми|нарзан|биттер|апероль|кампари|мартини|бейлис|егермейстер|просекко)/i.test(lowerName)) {
    return 'бут';
  }
  if (/(сироп|сок|молоко|сливки|морс|вода питьев|масло оливк|масло растит|уксус|соус соев)/i.test(lowerName)) {
    return /\b(0[.,]\d+|1|1[.,]5|2|5)\s*л\b/i.test(lowerName) ? 'бут' : 'л';
  }
  if (/(кофе\s*зерн|зерно|чай\s*лист|лимон|лайм|апельсин|мята|ягод|фрукт|овощ|сыр|творог|масло\s*слив|мука|сахар|соль|специи|мясо|куриц|филе|рыб|лосось|кревет|лед\b|лёд\b|пюре|орех)/i.test(lowerName)) {
    return 'кг';
  }
  if (/(салфет|стакан|трубоч|крышк|перчат|пакет|фольг|пленк|губк|упаков|короб)/i.test(lowerName)) {
    return 'уп';
  }
  return 'шт';
}

function stripPageNumberFragmentsServer(raw: string): string {
  return String(raw || '')
    .replace(/(?:^|\s)(?:стр\.?|страница|лист|page)\s*(?:№|#)?\s*\d+(?:\s*(?:из|\/)\s*\d+)?(?=$|\s)/giu, ' ')
    .replace(/(?:^|\s)\d+\s+из\s+\d+(?=$|\s)/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCodeAndCleanNameServer(
  rawName: string,
  explicitCode?: string
): { name: string; code?: string } {
  let name = stripPageNumberFragmentsServer(rawName)
    .replace(/^[\s\-=*•·.,:;!?/\\|+_~`"'()[\]{}<>]+|[\s\-=*•·.,:;!?/\\|+_~`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  let code =
    typeof explicitCode === 'string' && explicitCode.trim()
      ? explicitCode.trim().replace(/^(?:арт\.?|артикул|код|sku|№)\s*[:#-]?\s*/iu, '').trim()
      : undefined;

  const prefixedCodeMatch = name.match(
    /^(?:арт\.?|артикул|код|sku|№)\s*[:#-]?\s*([A-Za-zА-ЯЁа-яё0-9][A-Za-zА-ЯЁа-яё0-9._/-]{0,24})\s*[-–—:.)]?\s+(.+)$/iu
  );
  if (prefixedCodeMatch) {
    const candidateCode = prefixedCodeMatch[1].trim();
    const restName = prefixedCodeMatch[2].trim();
    if (restName.length >= 2) {
      if (!code && (candidateCode.length >= 4 || /^0\d+/.test(candidateCode) || /[A-Za-zА-ЯЁа-яё]/.test(candidateCode))) {
        code = candidateCode;
      }
      name = restName;
    }
  } else {
    const leadingNumericCode = name.match(
      /^(\d{4,14}|0\d{2,12}|[A-ZА-ЯЁ]{1,4}[-_/.]\d{2,10})\s*[-–—:.)]?\s+([А-ЯЁA-Za-z«"].+)$/u
    );
    if (leadingNumericCode) {
      if (!code) code = leadingNumericCode[1].trim();
      name = leadingNumericCode[2].trim();
    } else {
      name = name.replace(/^\d{1,3}[.)]\s+/, '').trim();
    }
  }

  name = name
    .replace(/^[\s\-=*•·.,:;!?/\\|+_~`"'()[\]{}<>]+|[\s\-=*•·.,:;!?/\\|+_~`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return code ? { name, code } : { name };
}

function isCleanRevisionServerName(name: string): boolean {
  const cleaned = name
    .replace(/^[\s\-=*•·.,:;!?/\\|+_~`"'()[\]{}<>]+|[\s\-=*•·.,:;!?/\\|+_~`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2) return false;
  if (/[=*|~_\\]/.test(cleaned)) return false;
  if (/^[-=*_~•·.,:;!?/\\|+()[\]{}<>0-9\s№#]+$/.test(cleaned)) return false;
  if (/^(?:стр\.?|страница|лист|page)?\s*\d+\s*(?:из|\/)\s*\d+\s*$/iu.test(cleaned)) return false;
  if (/^(?:стр\.?|страница|лист|page)\s*(?:№|#)?\s*\d+/iu.test(cleaned)) return false;
  const letters = cleaned.match(/[а-яёa-z]/gi);
  if (!letters || letters.length < 2) return false;
  if (!/[аеёиоуыэюяaeiouy]/i.test(cleaned)) return false;
  if (
    /(?:^|[\s«"(.,:;№#-])(?:организация|ип|ооо|оао|зао|пао|ао|инн|кпп|огрн|огрнип|бланк\s+инвентаризац\p{L}*|инвентаризационн\p{L}*\s+опис\p{L}*|ведомост\p{L}*|единица\s+измерения|ед\.?\s*изм|наименование|номенклатура|количество|кол-во|остаток|факт|артикул|итого|всего)(?=$|[\s»").:,№#-])/iu.test(
      cleaned
    ) &&
    cleaned.length < 70
  ) {
    return false;
  }
  if (/^(итого|всего|подпись|дата|бланк|ревизия|инвентаризация|составил|принял|код|артикул)$/iu.test(cleaned)) {
    return false;
  }
  return true;
}

function parseAiScanItemsPayload(
  rawText: string
): Array<{ name: string; code?: string; barcode?: string; unit: string; zone?: string; actualQty?: number }> {
  const cleaned = tryExtractJsonString(rawText) || rawText.trim();
  const parsed = JSON.parse(cleaned);
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).items)
    ? ((parsed as Record<string, unknown>).items as unknown[])
    : [];

  return arr
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => {
      const rawName = typeof entry.name === 'string' ? entry.name.trim().replace(/\s+/g, ' ') : '';
      const rawCode = typeof entry.code === 'string' ? entry.code : typeof entry.sku === 'string' ? entry.sku : undefined;
      const rawBarcode =
        typeof entry.barcode === 'string' && entry.barcode.trim()
          ? entry.barcode.trim().slice(0, 32)
          : undefined;
      const { name, code } = extractCodeAndCleanNameServer(rawName, rawCode);
      const unit = normalizeRevisionUnitServer(entry.unit, name);
      const zone =
        typeof entry.zone === 'string' && entry.zone.trim()
          ? entry.zone.trim().replace(/\s+/g, ' ')
          : undefined;
      const rawQty = entry.actualQty ?? entry.qty ?? entry.fact;
      let actualQty: number | undefined;
      if (typeof rawQty === 'number' && Number.isFinite(rawQty) && rawQty > 0) {
        actualQty = Math.round(rawQty * 1000) / 1000;
      } else if (typeof rawQty === 'string' && rawQty.trim()) {
        const parsedQty = Number(rawQty.trim().replace(',', '.'));
        if (Number.isFinite(parsedQty) && parsedQty > 0) {
          actualQty = Math.round(parsedQty * 1000) / 1000;
        }
      }

      const item: {
        name: string;
        code?: string;
        barcode?: string;
        unit: string;
        zone?: string;
        actualQty?: number;
      } = {
        name,
        unit,
      };
      if (code) item.code = code;
      if (rawBarcode) item.barcode = rawBarcode;
      if (zone) item.zone = zone;
      if (actualQty !== undefined) item.actualQty = actualQty;
      return item;
    })
    .filter((item) => isCleanRevisionServerName(item.name));
}

// Revision constructor AI parser (dual-channel: Vision photo/PDF scans + Text fallback)
app.post('/api/ai/scan', async (req, res) => {
  try {
    const channel = req.body?.channel === 'text' ? 'text' : 'vision';
    const rawFileText = typeof req.body?.fileText === 'string' ? req.body.fileText.trim() : '';
    const rawBase64Input = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    const rawImageUrls = Array.isArray(req.body?.imageUrls) ? req.body.imageUrls : [];

    const inlineImages: Array<{ mimeType: string; data: string }> = [];

    if (rawBase64Input) {
      if (rawBase64Input.length > 22_000_000) {
        return res.status(413).json({
          error: 'FILE_TOO_LARGE',
          detail: 'Размер изображения слишком велик. Выберите фото меньшего размера.',
        });
      }
      let cleanBase64 = rawBase64Input;
      let resolvedMimeType =
        typeof req.body?.mimeType === 'string' &&
        /^image\/(jpeg|jpg|png|webp|gif|heic|heif)$/i.test(req.body.mimeType.trim())
          ? req.body.mimeType.trim().toLowerCase()
          : 'image/jpeg';

      const dataUrlParsed = parseDataUrlToInlineData(rawBase64Input);
      if (dataUrlParsed) {
        cleanBase64 = dataUrlParsed.data;
        if (/^image\/(jpeg|jpg|png|webp|gif|heic|heif)$/i.test(dataUrlParsed.mimeType)) {
          resolvedMimeType = dataUrlParsed.mimeType.toLowerCase();
        }
      }
      if (resolvedMimeType === 'image/jpg') {
        resolvedMimeType = 'image/jpeg';
      }
      inlineImages.push({ mimeType: resolvedMimeType, data: cleanBase64 });
    }

    for (const url of rawImageUrls.slice(0, 3)) {
      if (typeof url !== 'string' || !url.trim()) continue;
      if (url.length > 10_000_000) continue;
      const parsed = parseDataUrlToInlineData(url.trim());
      if (parsed && /^image\/(jpeg|jpg|png|webp|gif)$/i.test(parsed.mimeType)) {
        inlineImages.push({
          mimeType: parsed.mimeType === 'image/jpg' ? 'image/jpeg' : parsed.mimeType.toLowerCase(),
          data: parsed.data,
        });
      }
    }

    const isVisionChannel = channel === 'vision' || inlineImages.length > 0;
    if (isVisionChannel && inlineImages.length === 0) {
      return res.status(400).json({
        error: 'EMPTY_PARTS',
        detail: 'Изображение не передано.',
      });
    }
    if (!isVisionChannel && !rawFileText) {
      return res.status(400).json({
        error: 'EMPTY_PARTS',
        detail: 'Текст документа для распознавания пуст.',
      });
    }
    if (rawFileText.length > 40_000) {
      return res.status(413).json({
        error: 'FILE_TOO_LARGE',
        detail: 'Текст документа превышает допустимый размер.',
      });
    }

    const knownZones: string[] = Array.isArray(req.body?.knownZones)
      ? req.body.knownZones
          .filter((z: unknown): z is string => typeof z === 'string' && z.trim().length > 0)
          .slice(0, 50)
          .map((z: string) => z.trim().slice(0, 80))
      : [];

    const envGeminiKey =
      process.env.GEMINI_API_KEY &&
      !process.env.GEMINI_API_KEY.startsWith('__AIST') &&
      process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
        ? process.env.GEMINI_API_KEY
        : '';

    const geminiKey = DEFAULT_GEMINI_SERVER_KEY || envGeminiKey;
    const openRouterKey = process.env.OPENROUTER_API_KEY || DEFAULT_OPENROUTER_SERVER_KEY;

    if (!geminiKey && !openRouterKey) {
      return res.status(500).json({
        error: 'INVALID_API_KEY',
        detail: 'Серверный ключ Gemini/OpenRouter API не настроен.',
      });
    }

    const zonesContext =
      knownZones.length > 0
        ? `Известные зоны хранения (комнаты): ${knownZones.join(', ')}. Указывай поле zone ТОЛЬКО если зона явно написана в бланке/строке/заголовке секции; если зона не указана — опусти поле zone.`
        : 'Указывай поле zone ТОЛЬКО если место хранения явно написано в бланке; иначе опусти поле zone.';

    const promptText = `Ты ассистент инвентаризации в баре, кафе и на кухне.
Извлеки из ${isVisionChannel ? 'фото/скана бланка ревизии' : 'текста/таблицы ревизии'} все реальные товарные позиции (номенклатуру).
Правила очистки (СТРОГО ОБЯЗАТЕЛЬНЫ):
1. Запрещено включать в items и в поле name:
   - нумерацию страниц ("2 из 5", "стр. 1 из 10", "1/3", "страница 2", "лист 1") и строки только из чисел;
   - шапку и реквизиты документа ("Организация", "ИП ...", "ООО ...", "АО ...", "ИНН", "КПП", "ОГРН", "Бланк инвентаризации", "Инвентаризационная опись", "Ведомость");
   - заголовки столбцов ("Наименование", "Номенклатура", "Единица измерения", "Ед. изм.", "Код", "Артикул", "Количество", "Остаток", "Факт");
   - итоговые строки и подписи ("Итого", "Всего", "Подпись", "Дата", "=", "---").
2. Для каждой товарной позиции верни:
   - name: ТОЛЬКО чистое наименование товара без порядкового номера, без артикула/кода (например, не "001245 Ром Bacardi", а "Ром Bacardi") и без номера страницы;
   - code: (необязательно) артикул/код/SKU товара, если он указан в строке или отдельном столбце (не включай его внутрь name);
   - barcode: (необязательно) штрихкод товара, если он указан в отдельном столбце;
   - unit: строго одно из ("шт", "л", "мл", "кг", "г", "бут", "уп"). Если единица не написана явно — определи по смыслу товара (алкоголь/напитки в таре -> "бут", разливное/сиропы/молоко -> "л", весовое/сыпучее/фрукты/кофе в зёрнах/лёд -> "кг", расходники/упаковки -> "уп", поштучное -> "шт");
   - zone: (необязательно) только если в бланке явно указана зона/склад/холодильник;
   - actualQty: (необязательно, число > 0) заполняй ТОЛЬКО если в строке явно указано фактическое количество/остаток (не придумывай и не подставляй 0).
${zonesContext}
Верни СТРОГО JSON по схеме: { "items": [{ "name": "...", "code": "...", "barcode": "...", "unit": "шт" }] }.`;

    const startedAt = Date.now();
    const totalBudgetMs = isVisionChannel ? 29000 : 24000;
    let lastError: { status: number; message: string; isTimeout?: boolean } | null = null;
    let geminiErrorNote = '';

    if (geminiKey) {
      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const geminiModels = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
      for (const modelName of geminiModels) {
        const remainingMs = totalBudgetMs - (Date.now() - startedAt);
        if (remainingMs <= 3500) {
          lastError = { status: 504, message: 'Превышен лимит времени Gemini', isTimeout: true };
          break;
        }

        const userParts: any[] = [
          {
            text: isVisionChannel
              ? promptText
              : `${promptText}\n\nИсходный текст документа:\n${rawFileText.slice(0, 15000)}`,
          },
        ];
        if (isVisionChannel) {
          for (const img of inlineImages) {
            userParts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            });
          }
        }

        const attemptTimeout = Math.min(isVisionChannel ? 14000 : 12000, remainingMs - 1000);
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: [{ role: 'user', parts: userParts }],
            config: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              abortSignal: AbortSignal.timeout(Math.max(3000, attemptTimeout)),
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        code: { type: Type.STRING },
                        barcode: { type: Type.STRING },
                        unit: { type: Type.STRING },
                        zone: { type: Type.STRING },
                        actualQty: { type: Type.NUMBER },
                      },
                      required: ['name', 'unit'],
                    },
                  },
                },
                required: ['items'],
              },
            },
          });

          const rawText = response.text?.trim() || '';
          if (rawText) {
            const items = parseAiScanItemsPayload(rawText);
            return res.json({ success: true, items, provider: `gemini:${modelName}` });
          }
          geminiErrorNote = `Gemini (${modelName}): пустой ответ`;
          lastError = { status: 502, message: geminiErrorNote };
        } catch (gemErr: any) {
          const errMsg = String(gemErr?.message || `Ошибка модели ${modelName}`);
          const isTimeout = gemErr?.name === 'TimeoutError' || gemErr?.name === 'AbortError' || /timeout|aborted/i.test(errMsg);
          const isQuota = gemErr?.status === 429 || /429|RESOURCE_EXHAUSTED|quota/i.test(errMsg);
          const isAuth = gemErr?.status === 401 || gemErr?.status === 403 || /API key|PERMISSION_DENIED|unauthorized/i.test(errMsg);

          geminiErrorNote = `Gemini [${modelName}]: ${errMsg.slice(0, 160)}`;
          lastError = {
            status: isTimeout ? 504 : isQuota ? 429 : isAuth ? 401 : 502,
            message: geminiErrorNote,
            isTimeout,
          };
          console.warn(`[/api/ai/scan] ${modelName} failed:`, geminiErrorNote);
          if (isAuth) break;
        }
      }
    }

    // Fallback channel via OpenRouter free models inside remaining budget
    if (openRouterKey) {
      const modelSequence = isVisionChannel ? VISION_FREE_MODELS : TEXT_FREE_MODELS;
      const openRouterUserContent = isVisionChannel
        ? [
            { type: 'text', text: promptText },
            ...inlineImages.map((img) => ({
              type: 'image_url',
              image_url: { url: `data:${img.mimeType};base64,${img.data}` },
            })),
          ]
        : `${promptText}\n\nИсходный текст документа:\n${rawFileText.slice(0, 15000)}`;

      for (const modelName of modelSequence) {
        const remainingMs = totalBudgetMs - (Date.now() - startedAt);
        if (remainingMs <= 1800) {
          lastError = {
            status: 504,
            message: combineTtkErrorDetails(geminiErrorNote, 'Превышен общий таймаут ожидания'),
            isTimeout: true,
          };
          break;
        }

        const attemptTimeout = Math.min(isVisionChannel ? 11000 : 10000, remainingMs - 500);
        try {
          const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${openRouterKey}`,
              'HTTP-Referer': 'https://chaspik.app',
              'X-Title': 'ChasPik Revision AI Import',
            },
            body: JSON.stringify({
              model: modelName,
              messages: [{ role: 'user', content: openRouterUserContent }],
              max_tokens: 2400,
              temperature: 0.1,
            }),
            signal: AbortSignal.timeout(Math.max(2000, attemptTimeout)),
          });

          const body = await response.json().catch(() => null);
          if (response.ok) {
            const extracted = extractValidJsonFromChoice(body?.choices?.[0]);
            if (extracted) {
              const items = parseAiScanItemsPayload(extracted);
              return res.json({ success: true, items, provider: `openrouter:${modelName}` });
            }
            lastError = { status: 502, message: `Пустой ответ от OpenRouter (${modelName})` };
            continue;
          }

          const apiMessage = String(body?.error?.message || `HTTP ${response.status}`);
          if (response.status === 401 || response.status === 403 || /api key|unauthorized/i.test(apiMessage)) {
            return res.status(400).json({
              error: 'INVALID_API_KEY',
              detail: combineTtkErrorDetails(geminiErrorNote, apiMessage),
            });
          }
          if (isOpenRouterDailyFreeLimitError(response.status, apiMessage)) {
            return res.status(429).json({
              error: 'QUOTA_EXCEEDED',
              detail: combineTtkErrorDetails(geminiErrorNote, `Лимит OpenRouter 429: ${apiMessage}`),
            });
          }
          lastError = { status: response.status, message: `[${response.status}] ${apiMessage}` };
        } catch (orErr: any) {
          const isTimeout = orErr?.name === 'TimeoutError' || orErr?.name === 'AbortError';
          lastError = {
            status: isTimeout ? 504 : 502,
            message: orErr?.message || `Ошибка OpenRouter (${modelName})`,
            isTimeout,
          };
        }
      }
    }

    const detail = combineTtkErrorDetails(geminiErrorNote, lastError?.message) || 'Не удалось распознать документ';
    if (lastError?.isTimeout || lastError?.status === 504) {
      return res.status(504).json({ error: 'TIMEOUT', detail });
    }
    if (lastError?.status === 429) {
      return res.status(429).json({ error: 'QUOTA_EXCEEDED', detail });
    }
    if (lastError?.status === 401 || lastError?.status === 403) {
      return res.status(400).json({ error: 'INVALID_API_KEY', detail });
    }
    return res.status(502).json({ error: 'API_ERROR', detail });
  } catch (err: any) {
    console.error('Error in POST /api/ai/scan:', err);
    return res.status(500).json({
      error: 'NETWORK_ERROR',
      detail: err?.message || 'Внутренняя ошибка сервера распознавания.',
    });
  }
});

// Serve PDF.js worker from same-origin without Vite ?url/?import rewrite or cross-origin blob wrapper
app.get('/api/pdf-worker.mjs', (_req, res) => {
  const workerPath = path.resolve(__dirname, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs');
  res.type('application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(workerPath, (err) => {
    if (err && !res.headersSent) {
      res.status(404).type('text/plain').send('PDF worker not found');
    }
  });
});

// Setup Vite middlewares for dev or serve static files in production
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://0.0.0.0:${PORT} with Supabase backend`);
  });
}

startServer();
