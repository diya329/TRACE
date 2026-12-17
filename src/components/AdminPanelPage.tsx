import React, { useEffect, useState } from 'react';
import {
  Users,
  Sliders,
  KeyRound,
  ScrollText,
  Palette,
  RefreshCw,
  Plus,
  CheckCircle2,
  Shield,
} from 'lucide-react';
import type {
  AppSettings,
  AuditLogEntry,
  ClassificationProfile,
  OfficerUser,
  ReferenceCardConfig,
  SigningKeySummary,
  UserRole,
} from '../types/trace';
import { traceApi } from '../lib/api';

interface AdminPanelPageProps {
  profiles: ClassificationProfile[];
  referenceCards: ReferenceCardConfig[];
  settings: AppSettings;
  onCatalogUpdated: () => Promise<void>;
}

type AdminTab = 'users' | 'profiles' | 'cards' | 'keys' | 'audit' | 'settings';

export const AdminPanelPage: React.FC<AdminPanelPageProps> = ({
  profiles,
  referenceCards,
  settings,
  onCatalogUpdated,
}) => {
  const [tab, setTab] = useState<AdminTab>('users');
  const [users, setUsers] = useState<OfficerUser[]>([]);
  const [keys, setKeys] = useState<SigningKeySummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  // Create Officer state
  const [newOfficerId, setNewOfficerId] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('FIELD_OFFICER');
  const [newUnit, setNewUnit] = useState('Metro Narcotics Task Force');
  const [newPassword, setNewPassword] = useState('TraceField@2026');

  // Create Classification Profile state
  const [profName, setProfName] = useState('');
  const [profMfg, setProfMfg] = useState('');
  const [profTestType, setProfTestType] = useState('');
  const [profVersion, setProfVersion] = useState('v1.0-demo');
  const [profRefCardId, setProfRefCardId] = useState(referenceCards[0]?.id || '');
  const [profValStatus, setProfValStatus] = useState<'DEMONSTRATION_ONLY' | 'LAB_VALIDATED'>(
    'DEMONSTRATION_ONLY'
  );
  const [profPosLabel, setProfPosLabel] = useState('Primary Chromogenic Shift');
  const [profPosHex, setProfPosHex] = useState('#5B2C88');
  const [profPosDeltaE, setProfPosDeltaE] = useState(22);
  const [profNegLabel, setProfNegLabel] = useState('Unchanged Control');
  const [profNegHex, setProfNegHex] = useState('#B2B8BE');
  const [profNegDeltaE, setProfNegDeltaE] = useState(20);
  const [profMinConf, setProfMinConf] = useState(70);

  // Create Reference Card state
  const [cardName, setCardName] = useState('');
  const [cardMfg, setCardMfg] = useState('');
  const [cardVersion, setCardVersion] = useState('v1.0');

  // Settings form state
  const [localSettings, setLocalSettings] = useState<AppSettings>(settings);

  const loadAdminData = async () => {
    try {
      const [uRes, kRes, aRes] = await Promise.all([
        traceApi.adminListUsers(),
        traceApi.adminGetSigningKeys(),
        traceApi.adminGetAuditLogs(),
      ]);
      setUsers(uRes.users);
      setKeys(kRes.keys);
      setAuditLogs(aRes.auditLogs);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to load admin resources.');
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, []);

  useEffect(() => {
    setLocalSettings(settings);
  }, [settings]);

  const flash = (msg: string) => {
    setErrMsg('');
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 4000);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    try {
      await traceApi.adminCreateUser({
        officerId: newOfficerId,
        name: newName,
        email: newEmail,
        role: newRole,
        unit: newUnit,
        badgeNumber: newOfficerId,
        password: newPassword,
      });
      setNewOfficerId('');
      setNewName('');
      setNewEmail('');
      await loadAdminData();
      flash('Officer account created and recorded in audit log.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create officer.');
    }
  };

  const handleToggleUserStatus = async (u: OfficerUser) => {
    try {
      await traceApi.adminUpdateUser(u.id, {
        status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
      });
      await loadAdminData();
      flash(`Updated account status for ${u.officerId}.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleRoleChange = async (u: OfficerUser, role: UserRole) => {
    try {
      await traceApi.adminUpdateUser(u.id, { role });
      await loadAdminData();
      flash(`Updated role for ${u.officerId} to ${role}.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    try {
      await traceApi.adminCreateProfile({
        name: profName,
        kitManufacturer: profMfg,
        testType: profTestType,
        referenceCardId: profRefCardId || referenceCards[0]?.id || '',
        version: profVersion,
        validationStatus: profValStatus,
        minConfidenceForCall: profMinConf,
        positiveHex: profPosHex,
        positiveLabel: profPosLabel,
        positiveMaxDeltaE: profPosDeltaE,
        negativeHex: profNegHex,
        negativeLabel: profNegLabel,
        negativeMaxDeltaE: profNegDeltaE,
        methodologyNotes: `Kit-specific CIELAB profile configured via TRACE Admin (${profValStatus}).`,
      });
      setProfName('');
      setProfMfg('');
      setProfTestType('');
      await Promise.all([onCatalogUpdated(), loadAdminData()]);
      flash('New versioned classification profile saved and audited.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save profile.');
    }
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    try {
      await traceApi.adminCreateReferenceCard({
        name: cardName,
        manufacturer: cardMfg,
        version: cardVersion,
      });
      setCardName('');
      setCardMfg('');
      await Promise.all([onCatalogUpdated(), loadAdminData()]);
      flash('Versioned reference card created and audited.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create reference card.');
    }
  };

  const handleRotateKey = async () => {
    setErrMsg('');
    try {
      const res = await traceApi.adminRotateSigningKey();
      setKeys(res.keys);
      await loadAdminData();
      flash(
        `Rotated active Ed25519 signing key to ${res.key.keyId}. Previous keys remain archived for verification.`
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Key rotation failed.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    try {
      await traceApi.adminUpdateSettings(localSettings);
      await Promise.all([onCatalogUpdated(), loadAdminData()]);
      flash('Application settings updated and logged.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'users', label: 'Officers & Roles', icon: <Users className="w-4 h-4" /> },
    { id: 'profiles', label: 'Kit Profiles', icon: <Palette className="w-4 h-4" /> },
    { id: 'cards', label: 'Reference Cards', icon: <Shield className="w-4 h-4" /> },
    { id: 'keys', label: 'Signing Keys', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'audit', label: 'Audit Logs', icon: <ScrollText className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Sliders className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-white/[0.08]">
        <h1 className="text-2xl font-semibold text-white">System Administration</h1>
        <p className="text-xs text-slate-400 mt-1">
          Manage officer accounts, access roles, versioned reference cards, kit classification
          profiles, Ed25519 signing keys, and immutable audit logs.
        </p>
      </div>

      {/* Horizontal Underline Navigation */}
      <div className="flex items-center gap-6 overflow-x-auto border-b border-white/[0.08]">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`relative inline-flex items-center gap-2 pb-3 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === t.id ? 'text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className={tab === t.id ? 'text-[#20C4D8]' : 'text-slate-500'}>{t.icon}</span>
            <span>{t.label}</span>
            {tab === t.id && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-[#20C4D8]"
              />
            )}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="flex items-center gap-2 p-3.5 rounded-md bg-emerald-950/40 border border-emerald-500/50 text-emerald-200 text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errMsg && (
        <div className="p-3.5 rounded-md bg-rose-950/50 border border-rose-700/60 text-rose-200 text-xs">
          {errMsg}
        </div>
      )}

      {/* TAB 1: OFFICERS & ROLES */}
      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-[#0F1726] border border-white/[0.09] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.09]">
              <h2 className="text-base font-semibold text-white">Registered Officer Accounts</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.09] text-slate-400 bg-[#0C1320]">
                    <th className="py-3 px-4">Officer</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Unit</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4">
                        <div className="text-white font-semibold">{u.name}</div>
                        <div className="font-mono text-slate-400 text-[11px]">
                          {u.officerId} · {u.email}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={u.role}
                          onChange={(e) => void handleRoleChange(u, e.target.value as UserRole)}
                          className="px-2 py-1.5 rounded bg-[#0B111C] border border-white/[0.09] text-xs text-slate-100"
                        >
                          <option value="FIELD_OFFICER">FIELD OFFICER</option>
                          <option value="SUPERVISOR">SUPERVISOR</option>
                          <option value="ADMIN">ADMIN</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 text-slate-300">{u.unit}</td>
                      <td className="py-3 px-4 font-mono">
                        <span
                          className={u.status === 'ACTIVE' ? 'text-emerald-400' : 'text-rose-400'}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void handleToggleUserStatus(u)}
                          className="text-[#20C4D8] hover:underline cursor-pointer"
                        >
                          {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form
            onSubmit={handleCreateUser}
            className="lg:col-span-4 bg-[#0F1726] border border-white/[0.09] rounded-lg p-5 space-y-3"
          >
            <h3 className="text-base font-semibold text-white">Provision Officer Account</h3>
            <input
              type="text"
              required
              value={newOfficerId}
              onChange={(e) => setNewOfficerId(e.target.value)}
              placeholder="Officer ID (e.g. OFF-5021)"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs font-mono"
            />
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name & Rank"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Official Email"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            >
              <option value="FIELD_OFFICER">Field Officer</option>
              <option value="SUPERVISOR">Supervising Officer</option>
              <option value="ADMIN">Administrator</option>
            </select>
            <input
              type="text"
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
              placeholder="Assigned Division / Unit"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Temporary Password (min 8 chars)"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[44px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] text-[#101827] font-semibold text-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Officer</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: CLASSIFICATION PROFILES */}
      {tab === 'profiles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            {profiles.map((p) => (
              <div
                key={p.id}
                className="bg-[#0F1726] border border-white/[0.09] rounded-lg p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{p.name}</div>
                    <div className="text-xs text-slate-400 font-mono">
                      {p.id} · {p.version} · {p.kitManufacturer} · Ref Card: {p.referenceCardId}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-mono font-semibold whitespace-nowrap ${
                      p.validationStatus === 'LAB_VALIDATED' ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {p.validationStatus}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-[#0B111C] border border-white/[0.09] rounded p-3 space-y-1.5">
                    <div className="text-slate-400">Positive Target Bands (ΔE2000)</div>
                    {p.positiveBands.map((b) => (
                      <div key={b.label} className="flex items-center gap-2">
                        <span
                          className="w-4 h-4 rounded-sm border border-white/25 shrink-0"
                          style={{ backgroundColor: b.swatchHex }}
                        />
                        <span className="text-slate-200 truncate">{b.label}</span>
                        <span className="font-mono text-slate-400 ml-auto">≤{b.maxDeltaE}</span>
                      </div>
                    ))}
                  </div>
                  <div className="bg-[#0B111C] border border-white/[0.09] rounded p-3 space-y-1.5">
                    <div className="text-slate-400">Negative Control Bands (ΔE2000)</div>
                    {p.negativeBands.map((b) => (
                      <div key={b.label} className="flex items-center gap-2">
                        <span
                          className="w-4 h-4 rounded-sm border border-white/25 shrink-0"
                          style={{ backgroundColor: b.swatchHex }}
                        />
                        <span className="text-slate-200 truncate">{b.label}</span>
                        <span className="font-mono text-slate-400 ml-auto">≤{b.maxDeltaE}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-slate-400">{p.methodologyNotes}</p>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleCreateProfile}
            className="lg:col-span-5 bg-[#0F1726] border border-white/[0.09] rounded-lg p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold text-white">
              Add Kit-Specific Interpretation Profile
            </h3>
            <p className="text-xs text-slate-400">
              All profile additions are versioned and logged to the administrative audit trail.
            </p>
            <input
              type="text"
              required
              value={profName}
              onChange={(e) => setProfName(e.target.value)}
              placeholder="Profile Name (e.g. Simon's Reagent Kit v1)"
              className="w-full px-3 py-2 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={profMfg}
                onChange={(e) => setProfMfg(e.target.value)}
                placeholder="Kit Manufacturer"
                className="px-3 py-2 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
              />
              <input
                type="text"
                required
                value={profTestType}
                onChange={(e) => setProfTestType(e.target.value)}
                placeholder="Test Type"
                className="px-3 py-2 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={profVersion}
                onChange={(e) => setProfVersion(e.target.value)}
                placeholder="Version (v1.0)"
                className="px-3 py-2 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs font-mono"
              />
              <select
                value={profValStatus}
                onChange={(e) =>
                  setProfValStatus(e.target.value as 'DEMONSTRATION_ONLY' | 'LAB_VALIDATED')
                }
                className="px-3 py-2 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
              >
                <option value="DEMONSTRATION_ONLY">Demonstration Only</option>
                <option value="LAB_VALIDATED">Lab Validated</option>
              </select>
            </div>
            <select
              value={profRefCardId}
              onChange={(e) => setProfRefCardId(e.target.value)}
              className="w-full px-3 py-2 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            >
              {referenceCards.map((rc) => (
                <option key={rc.id} value={rc.id}>
                  Ref Card: {rc.name} ({rc.version})
                </option>
              ))}
            </select>

            <div className="grid grid-cols-3 gap-2 items-center text-xs">
              <input
                type="text"
                value={profPosLabel}
                onChange={(e) => setProfPosLabel(e.target.value)}
                placeholder="Positive Label"
                className="col-span-2 px-3 py-2 rounded bg-[#0B111C] border border-white/[0.09] text-white"
              />
              <input
                type="color"
                value={profPosHex}
                onChange={(e) => setProfPosHex(e.target.value)}
                aria-label="Positive target color"
                className="w-full h-9 rounded bg-[#0B111C] border border-white/[0.09] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 items-center text-xs">
              <input
                type="text"
                value={profNegLabel}
                onChange={(e) => setProfNegLabel(e.target.value)}
                placeholder="Negative Control Label"
                className="col-span-2 px-3 py-2 rounded bg-[#0B111C] border border-white/[0.09] text-white"
              />
              <input
                type="color"
                value={profNegHex}
                onChange={(e) => setProfNegHex(e.target.value)}
                aria-label="Negative control color"
                className="w-full h-9 rounded bg-[#0B111C] border border-white/[0.09] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label className="text-[11px] text-slate-400">Pos Max ΔE</label>
                <input
                  type="number"
                  value={profPosDeltaE}
                  onChange={(e) => setProfPosDeltaE(Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded bg-[#0B111C] border border-white/[0.09] text-white font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Neg Max ΔE</label>
                <input
                  type="number"
                  value={profNegDeltaE}
                  onChange={(e) => setProfNegDeltaE(Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded bg-[#0B111C] border border-white/[0.09] text-white font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Min Conf %</label>
                <input
                  type="number"
                  value={profMinConf}
                  onChange={(e) => setProfMinConf(Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded bg-[#0B111C] border border-white/[0.09] text-white font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 min-h-[44px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] text-[#101827] font-semibold text-xs cursor-pointer"
            >
              Publish Versioned Profile
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: REFERENCE CARDS */}
      {tab === 'cards' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            {referenceCards.map((card) => (
              <div
                key={card.id}
                className="bg-[#0F1726] border border-white/[0.09] rounded-lg p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{card.name}</div>
                    <div className="text-xs text-slate-400 font-mono">
                      {card.id} · {card.version} · {card.manufacturer}
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-400">
                    {card.patches.length} patches
                  </span>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                  {card.patches.map((pt) => (
                    <div key={pt.id} className="text-center space-y-1">
                      <div
                        className="h-8 rounded border border-white/25"
                        style={{ backgroundColor: `rgb(${pt.expectedRgb.join(',')})` }}
                      />
                      <div className="text-[10px] text-slate-300 truncate">{pt.name}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleCreateCard}
            className="lg:col-span-4 bg-[#0F1726] border border-white/[0.09] rounded-lg p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold text-white">Register Reference Card Version</h3>
            <input
              type="text"
              required
              value={cardName}
              onChange={(e) => setCardName(e.target.value)}
              placeholder="Card Name (e.g. NCB 8-Patch Field Card)"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            />
            <input
              type="text"
              required
              value={cardMfg}
              onChange={(e) => setCardMfg(e.target.value)}
              placeholder="Issuing Lab / Manufacturer"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs"
            />
            <input
              type="text"
              required
              value={cardVersion}
              onChange={(e) => setCardVersion(e.target.value)}
              placeholder="Version (e.g. v2.2)"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-xs font-mono"
            />
            <button
              type="submit"
              className="w-full py-2.5 min-h-[44px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] text-[#101827] font-semibold text-xs cursor-pointer"
            >
              Add Versioned Card
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: SIGNING KEYS */}
      {tab === 'keys' && (
        <div className="bg-[#0F1726] border border-white/[0.09] rounded-lg p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                Server-Side Ed25519 Signing Key Registry
              </h2>
              <p className="text-xs text-slate-400">
                Private keys are held exclusively in server memory / secure environment secrets and
                never transmitted to the browser. Retired public keys stay registered so historical
                evidence always verifies.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRotateKey()}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] text-[#101827] font-semibold text-xs whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Rotate Signing Key</span>
            </button>
          </div>

          <div className="space-y-3">
            {keys.map((k) => (
              <div
                key={k.keyId}
                className="bg-[#0B111C] border border-white/[0.09] rounded-md p-4 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono font-bold text-white">{k.keyId}</div>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-slate-400">Signed: {k.recordsSignedCount}</span>
                    <span
                      className={
                        k.status === 'ACTIVE' ? 'text-emerald-400 font-semibold' : 'text-amber-300'
                      }
                    >
                      {k.status}
                    </span>
                  </div>
                </div>
                <div className="font-mono text-slate-400">
                  Public Key Fingerprint: <span className="text-[#20C4D8]">{k.publicKeyFingerprint}</span>
                </div>
                <div className="font-mono text-[11px] text-slate-500">Created: {k.createdAt}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="bg-[#0F1726] border border-white/[0.09] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.09] flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Immutable Security Audit Log</h2>
            <span className="text-xs font-mono text-slate-400">{auditLogs.length} entries</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.09] text-slate-400 bg-[#0C1320]">
                  <th className="py-2.5 px-4">UTC Timestamp</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Target</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {log.timestamp}
                    </td>
                    <td className="py-2.5 px-4 text-slate-200 whitespace-nowrap">
                      {log.userName} ({log.officerId})
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#20C4D8] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {log.targetId}
                    </td>
                    <td className="py-2.5 px-4 text-slate-300">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: APPLICATION SETTINGS */}
      {tab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-[#0F1726] border border-white/[0.09] rounded-lg p-6 space-y-4 max-w-2xl"
        >
          <h2 className="text-base font-semibold text-white">Agency &amp; Analysis Thresholds</h2>
          <div className="space-y-1">
            <label className="block text-xs text-slate-300">Agency Name (Printed on PDF Exports)</label>
            <input
              type="text"
              value={localSettings.agencyName}
              onChange={(e) => setLocalSettings({ ...localSettings, agencyName: e.target.value })}
              className="w-full px-3 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-slate-300">Division Name</label>
            <input
              type="text"
              value={localSettings.divisionName}
              onChange={(e) => setLocalSettings({ ...localSettings, divisionName: e.target.value })}
              className="w-full px-3 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-xs text-slate-300">Minimum Sharpness (Blur Threshold)</label>
              <input
                type="number"
                value={localSettings.minBlurThreshold}
                onChange={(e) =>
                  setLocalSettings({ ...localSettings, minBlurThreshold: Number(e.target.value) })
                }
                className="w-full px-3 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs text-slate-300">Minimum Confidence for Presumptive Call (%)</label>
              <input
                type="number"
                value={localSettings.minConfidenceThreshold}
                onChange={(e) =>
                  setLocalSettings({
                    ...localSettings,
                    minConfidenceThreshold: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2.5 min-h-[44px] rounded-md bg-[#0B111C] border border-white/[0.09] text-white text-sm font-mono"
              />
            </div>
          </div>
          <label className="flex items-center gap-3 text-xs text-slate-200 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={localSettings.autoFlagInconclusiveForSupervisor}
              onChange={(e) =>
                setLocalSettings({
                  ...localSettings,
                  autoFlagInconclusiveForSupervisor: e.target.checked,
                })
              }
              className="w-4 h-4 accent-[#20C4D8]"
            />
            <span>Automatically flag all INCONCLUSIVE classifications for supervisor review</span>
          </label>
          <button
            type="submit"
            className="px-5 py-2.5 min-h-[44px] rounded-md bg-[#20C4D8] hover:bg-[#19B0C3] text-[#101827] font-semibold text-xs cursor-pointer"
          >
            Save Configuration
          </button>
        </form>
      )}
    </div>
  );
};
