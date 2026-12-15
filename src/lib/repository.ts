import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { createSeedWorkspaceState } from "@/lib/seedData";
import type {
  AnalyticsSettings,
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  ControlDeskSaturdayShift,
  PauseBlock,
  ShiftPeriod,
  StorageMode,
  WorkspaceState,
} from "@/types/schedule";

const LOCAL_STORAGE_KEY = "escala_5x2_workspace_v1";

function loadLocalState(): WorkspaceState {
  if (typeof window === "undefined") {
    return createSeedWorkspaceState();
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      const seed = createSeedWorkspaceState();
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    const fallback = createSeedWorkspaceState();
    return {
      agents: Array.isArray(parsed.agents) && parsed.agents.length > 0 ? parsed.agents : fallback.agents,
      shifts: Array.isArray(parsed.shifts) ? parsed.shifts : fallback.shifts,
      settings: parsed.settings
        ? {
            ...fallback.settings,
            ...parsed.settings,
            hourlyDemand: {
              ...fallback.settings.hourlyDemand,
              ...(parsed.settings.hourlyDemand || {}),
            },
            saturdayHourlyDemand: {
              ...fallback.settings.saturdayHourlyDemand,
              ...(parsed.settings.saturdayHourlyDemand || {}),
            },
          }
        : fallback.settings,
      controlDeskMembers:
        Array.isArray(parsed.controlDeskMembers) && parsed.controlDeskMembers.length > 0
          ? parsed.controlDeskMembers
          : fallback.controlDeskMembers,
      controlDeskShifts: Array.isArray(parsed.controlDeskShifts)
        ? parsed.controlDeskShifts
        : fallback.controlDeskShifts,
    };
  } catch {
    return createSeedWorkspaceState();
  }
}

export function saveLocalState(state: WorkspaceState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignora erro de quota
  }
}

export interface LoadWorkspaceResult {
  state: WorkspaceState;
  mode: StorageMode;
  needsSeedInSupabase: boolean;
  errorMessage: string | null;
}

export async function loadWorkspace(): Promise<LoadWorkspaceResult> {
  const supabase = getSupabaseClient();
  if (!supabase || !isSupabaseConfigured) {
    return {
      state: loadLocalState(),
      mode: "local",
      needsSeedInSupabase: false,
      errorMessage: null,
    };
  }

  try {
    const [agentsRes, shiftsRes, settingsRes, cdMembersRes, cdShiftsRes] = await Promise.all([
      supabase.from("cc_agents").select("*").order("sort_order", { ascending: true }),
      supabase.from("cc_shifts").select("*"),
      supabase.from("cc_settings").select("*").eq("id", "default").maybeSingle(),
      supabase.from("cd_members").select("*").order("sort_order", { ascending: true }),
      supabase.from("cd_saturday_shifts").select("*"),
    ]);

    const firstError =
      agentsRes.error ||
      shiftsRes.error ||
      settingsRes.error ||
      cdMembersRes.error ||
      cdShiftsRes.error;

    if (firstError) {
      return {
        state: loadLocalState(),
        mode: "local",
        needsSeedInSupabase: false,
        errorMessage: `Erro ao consultar Supabase (${firstError.message}). Usando modo local temporariamente.`,
      };
    }

    const dbAgents = agentsRes.data || [];
    const dbCdMembers = cdMembersRes.data || [];

    if (dbAgents.length === 0 && dbCdMembers.length === 0) {
      // Banco conectado mas ainda sem dados -> mostra seed e oferece persistir com 1 clique
      return {
        state: createSeedWorkspaceState(),
        mode: "supabase",
        needsSeedInSupabase: true,
        errorMessage: null,
      };
    }

    const fallback = createSeedWorkspaceState();

    const agents: CallCenterAgent[] = dbAgents.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      period: (row.period as ShiftPeriod) || "manhã",
      dailyMinutes: Number(row.daily_minutes ?? 432),
      defaultStart: String(row.default_start ?? "08:00"),
      defaultEnd: String(row.default_end ?? "15:12"),
      saturdayStart: String(row.saturday_start ?? "08:00"),
      saturdayEnd: String(row.saturday_end ?? "15:12"),
      defaultOffWeekday: Number(row.default_off_weekday ?? 6),
      pauses: Array.isArray(row.pauses_json) ? (row.pauses_json as PauseBlock[]) : [],
      active: Boolean(row.active ?? true),
      sortOrder: Number(row.sort_order ?? 1),
    }));

    const shifts: CallCenterShift[] = (shiftsRes.data || []).map((row) => ({
      id: String(row.id),
      agentId: String(row.agent_id),
      shiftDate: String(row.shift_date),
      isOff: Boolean(row.is_off),
      startTime: row.start_time ? String(row.start_time) : null,
      endTime: row.end_time ? String(row.end_time) : null,
      customPauses: Array.isArray(row.custom_pauses_json)
        ? (row.custom_pauses_json as PauseBlock[])
        : null,
    }));

    const settingsRow = settingsRes.data;
    const settings: AnalyticsSettings = settingsRow
      ? {
          id: "default",
          tmaMinutes: Number(settingsRow.tma_minutes ?? 10),
          discountPauses: Boolean(settingsRow.discount_pauses ?? true),
          occupancyRate: Number(settingsRow.occupancy_rate ?? 1),
          hourlyDemand: normalizeDemandMap(
            settingsRow.hourly_demand_json,
            fallback.settings.hourlyDemand
          ),
          saturdayHourlyDemand: normalizeDemandMap(
            settingsRow.saturday_hourly_demand_json,
            fallback.settings.saturdayHourlyDemand
          ),
        }
      : fallback.settings;

    const controlDeskMembers: ControlDeskMember[] = dbCdMembers.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      defaultSchedule: String(row.default_schedule ?? "08h às 18h"),
      active: Boolean(row.active ?? true),
      sortOrder: Number(row.sort_order ?? 1),
    }));

    const controlDeskShifts: ControlDeskSaturdayShift[] = (cdShiftsRes.data || []).map((row) => ({
      id: String(row.id),
      memberId: String(row.member_id),
      saturdayDate: String(row.saturday_date),
      works: Boolean(row.works),
      compOffDate: row.comp_off_date ? String(row.comp_off_date) : null,
      notes: row.notes ? String(row.notes) : null,
    }));

    return {
      state: {
        agents,
        shifts,
        settings,
        controlDeskMembers,
        controlDeskShifts,
      },
      mode: "supabase",
      needsSeedInSupabase: false,
      errorMessage: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro desconhecido";
    return {
      state: loadLocalState(),
      mode: "local",
      needsSeedInSupabase: false,
      errorMessage: `Falha de conexão com Supabase (${msg}). Usando modo local.`,
    };
  }
}

function normalizeDemandMap(
  raw: unknown,
  fallback: Record<number, number>
): Record<number, number> {
  if (!raw || typeof raw !== "object") return { ...fallback };
  const result: Record<number, number> = { ...fallback };
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const hour = Number(k);
    const val = Number(v);
    if (!Number.isNaN(hour) && !Number.isNaN(val)) {
      result[hour] = val;
    }
  }
  return result;
}

export async function seedWorkspaceToSupabase(state: WorkspaceState): Promise<{ error: string | null }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { error: "Supabase não configurado." };

  const agentRows = state.agents.map((a) => ({
    id: a.id,
    name: a.name,
    period: a.period,
    daily_minutes: a.dailyMinutes,
    default_start: a.defaultStart,
    default_end: a.defaultEnd,
    saturday_start: a.saturdayStart,
    saturday_end: a.saturdayEnd,
    default_off_weekday: a.defaultOffWeekday,
    pauses_json: a.pauses,
    active: a.active,
    sort_order: a.sortOrder,
  }));

  const shiftRows = state.shifts.map((s) => ({
    id: s.id,
    agent_id: s.agentId,
    shift_date: s.shiftDate,
    is_off: s.isOff,
    start_time: s.startTime,
    end_time: s.endTime,
    custom_pauses_json: s.customPauses ?? null,
  }));

  const settingsRow = {
    id: "default",
    tma_minutes: state.settings.tmaMinutes,
    discount_pauses: state.settings.discountPauses,
    occupancy_rate: state.settings.occupancyRate,
    hourly_demand_json: state.settings.hourlyDemand,
    saturday_hourly_demand_json: state.settings.saturdayHourlyDemand,
  };

  const cdMemberRows = state.controlDeskMembers.map((m) => ({
    id: m.id,
    name: m.name,
    default_schedule: m.defaultSchedule,
    active: m.active,
    sort_order: m.sortOrder,
  }));

  const cdShiftRows = state.controlDeskShifts.map((s) => ({
    id: s.id,
    member_id: s.memberId,
    saturday_date: s.saturdayDate,
    works: s.works,
    comp_off_date: s.compOffDate,
    notes: s.notes ?? null,
  }));

  const r1 = await supabase.from("cc_agents").upsert(agentRows);
  if (r1.error) return { error: r1.error.message };

  const r2 = await supabase.from("cc_shifts").upsert(shiftRows);
  if (r2.error) return { error: r2.error.message };

  const r3 = await supabase.from("cc_settings").upsert(settingsRow);
  if (r3.error) return { error: r3.error.message };

  const r4 = await supabase.from("cd_members").upsert(cdMemberRows);
  if (r4.error) return { error: r4.error.message };

  const r5 = await supabase.from("cd_saturday_shifts").upsert(cdShiftRows);
  if (r5.error) return { error: r5.error.message };

  return { error: null };
}

export async function upsertCallCenterAgent(
  agent: CallCenterAgent,
  mode: StorageMode
): Promise<{ error: string | null }> {
  if (mode !== "supabase") return { error: null };
  const supabase = getSupabaseClient();
  if (!supabase) return { error: null };
  const { error } = await supabase.from("cc_agents").upsert({
    id: agent.id,
    name: agent.name,
    period: agent.period,
    daily_minutes: agent.dailyMinutes,
    default_start: agent.defaultStart,
    default_end: agent.defaultEnd,
    saturday_start: agent.saturdayStart,
    saturday_end: agent.saturdayEnd,
    default_off_weekday: agent.defaultOffWeekday,
    pauses_json: agent.pauses,
    active: agent.active,
    sort_order: agent.sortOrder,
    updated_at: new Date().toISOString(),
  });
  return { error: error ? error.message : null };
}

export async function deleteCallCenterAgent(agentId: string, mode: StorageMode): Promise<void> {
  if (mode !== "supabase") return;
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.from("cc_agents").delete().eq("id", agentId);
}

export async function upsertCallCenterShift(
  shift: CallCenterShift,
  mode: StorageMode
): Promise<{ error: string | null }> {
  if (mode !== "supabase") return { error: null };
  const supabase = getSupabaseClient();
  if (!supabase) return { error: null };
  const { error } = await supabase.from("cc_shifts").upsert(
    {
      id: shift.id,
      agent_id: shift.agentId,
      shift_date: shift.shiftDate,
      is_off: shift.isOff,
      start_time: shift.startTime,
      end_time: shift.endTime,
      custom_pauses_json: shift.customPauses ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "agent_id,shift_date" }
  );
  return { error: error ? error.message : null };
}

export async function upsertCallCenterShiftsBulk(
  shifts: CallCenterShift[],
  mode: StorageMode
): Promise<{ error: string | null }> {
  if (mode !== "supabase" || shifts.length === 0) return { error: null };
  const supabase = getSupabaseClient();
  if (!supabase) return { error: null };
  const now = new Date().toISOString();
  const rows = shifts.map((shift) => ({
    id: shift.id,
    agent_id: shift.agentId,
    shift_date: shift.shiftDate,
    is_off: shift.isOff,
    start_time: shift.startTime,
    end_time: shift.endTime,
    custom_pauses_json: shift.customPauses ?? null,
    updated_at: now,
  }));
  const { error } = await supabase
    .from("cc_shifts")
    .upsert(rows, { onConflict: "agent_id,shift_date" });
  return { error: error ? error.message : null };
}

export async function upsertAnalyticsSettings(
  settings: AnalyticsSettings,
  mode: StorageMode
): Promise<void> {
  if (mode !== "supabase") return;
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.from("cc_settings").upsert({
    id: "default",
    tma_minutes: settings.tmaMinutes,
    discount_pauses: settings.discountPauses,
    occupancy_rate: settings.occupancyRate,
    hourly_demand_json: settings.hourlyDemand,
    saturday_hourly_demand_json: settings.saturdayHourlyDemand,
    updated_at: new Date().toISOString(),
  });
}

export async function upsertControlDeskMember(
  member: ControlDeskMember,
  mode: StorageMode
): Promise<void> {
  if (mode !== "supabase") return;
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.from("cd_members").upsert({
    id: member.id,
    name: member.name,
    default_schedule: member.defaultSchedule,
    active: member.active,
    sort_order: member.sortOrder,
    updated_at: new Date().toISOString(),
  });
}

export async function deleteControlDeskMember(memberId: string, mode: StorageMode): Promise<void> {
  if (mode !== "supabase") return;
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.from("cd_members").delete().eq("id", memberId);
}

export async function upsertControlDeskShift(
  shift: ControlDeskSaturdayShift,
  mode: StorageMode
): Promise<void> {
  if (mode !== "supabase") return;
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.from("cd_saturday_shifts").upsert(
    {
      id: shift.id,
      member_id: shift.memberId,
      saturday_date: shift.saturdayDate,
      works: shift.works,
      comp_off_date: shift.compOffDate,
      notes: shift.notes ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "member_id,saturday_date" }
  );
}
