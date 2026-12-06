import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { useDatabaseStore } from '../../store/dbStore';
import { Settings, Save, User, Shield, Printer, MessageSquare, DollarSign, QrCode, Copy, ExternalLink, Download, Sparkles, Lock, ShoppingCart, WifiOff, KeyRound, X, Crown, Store, Plus, Trash2, Clock, Bell } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { localDb } from '../../lib/db/localClient';
import { toast } from 'sonner';
import { validateNumber, getNumberFromString, esVitalicia } from '../../lib/utils';
import { Switch } from '../../components/ui/switch';
import AccessPinsConfig from '../../components/AccessPinsConfig';
import QRCode from 'react-qr-code';
import { useOfflineAction } from '../../hooks/useOfflineDisabled';
import OfflineLimitBanner from '../../components/OfflineLimitBanner';

export default function SettingsView() {
  const { user, fetchUser, activateLicense } = useAuthStore();
  const { disabled: isOffline, message: offlineMessage } = useOfflineAction('guardar configuración del perfil');
  
  const [formData, setFormData] = useState({
    name: user?.name || '',
    businessName: user?.businessName || '',
    generateTicket: user?.generateTicket ?? false,
    ticketMessage: user?.ticketMessage || '¡Gracias por su visita!',
    phone: user?.phone || '',
    address: user?.address || '',
    businessHours: user?.businessHours || '',
    businessCode: user?.businessCode || '',
  });
  const [currencySettings, setCurrencySettings] = useState({
    usdEnabled: user?.usdEnabled ?? false,
    usdRate: user?.usdRate ?? 320,
    eurEnabled: user?.eurEnabled ?? false,
    eurRate: user?.eurRate ?? 350,
    cupEnabled: true,
    cupTransferEnabled: user?.cupTransferEnabled ?? false,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingSales, setIsSavingSales] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showLicenseModal, setShowLicenseModal] = useState(false);
  const [licenseKey, setLicenseKey] = useState('');
  const [activating, setActivating] = useState(false);
  const [menuUrl, setMenuUrl] = useState('');
  const [cajas, setCajas] = useState<any[]>([]);
  const [newCajaName, setNewCajaName] = useState('');
  const [loadingCajas, setLoadingCajas] = useState(false);
  const priceLists = useDatabaseStore((state) => state.priceLists);
  const roles = useDatabaseStore((state) => state.roles);
  const savePriceList = useDatabaseStore((state) => state.savePriceList);
  const deletePriceList = useDatabaseStore((state) => state.deletePriceList);
  const fetchPriceLists = useDatabaseStore((state) => state.fetchPriceLists);
  const [listName, setListName] = useState('');
  const [listDefault, setListDefault] = useState(false);
  const [listRoles, setListRoles] = useState<string[]>([]);
  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [listToDelete, setListToDelete] = useState<any>(null);
  const tables = useDatabaseStore((state) => state.tables);
  const addTable = useDatabaseStore((state) => state.addTable);
  const deleteTable = useDatabaseStore((state) => state.deleteTable);
  const [tableName, setTableName] = useState('');
  const [tableZone, setTableZone] = useState('');
  const [tableToDelete, setTableToDelete] = useState<any>(null);
  const [cajaToDelete, setCajaToDelete] = useState<any>(null);
  const [doubleShiftEnabled, setDoubleShiftEnabled] = useState(false);
  const [shiftCutoffHour, setShiftCutoffHour] = useState(15);
  // Respaldo de la BD local (spec 002). Solo owner (la ruta /settings ya es owner-only).
  const [backupDir, setBackupDir] = useState('');
  const [backupIntervalH, setBackupIntervalH] = useState(6);
  const [backupKeepN, setBackupKeepN] = useState(5);
  const [backupLastAt, setBackupLastAt] = useState<string | null>(null);
  const [backupLastError, setBackupLastError] = useState('');
  const [backupFiles, setBackupFiles] = useState<{ file: string; size: number; mtimeMs: number }[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupRestoreFile, setBackupRestoreFile] = useState<string | null>(null);
  // Alertas locales (spec 006).
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [alertExpiryDays, setAlertExpiryDays] = useState(7);
  const [alertLicenseDays, setAlertLicenseDays] = useState(7);

  const loadCajas = async () => {
    setLoadingCajas(true);
    try {
      const res = await localDb.from('cajas').select('*').order('created_at', { ascending: true });
      setCajas(Array.isArray(res.data) ? res.data : []);
    } catch { /* ignore */ }
    setLoadingCajas(false);
  };

  const loadShiftSettings = async () => {
    try {
      const res = await localDb.settings.get('');
      const all = res?.data || {};
      setDoubleShiftEnabled(!!all.double_shift_enabled);
      setShiftCutoffHour(typeof all.shift_cutoff_hour === 'number' ? all.shift_cutoff_hour : 15);
    } catch { /* usa los valores por defecto */ }
  };

  const loadBackupStatus = async () => {
    try {
      const res = await localDb.backup.status();
      const d = res?.data;
      if (!d) return;
      setBackupDir(typeof d.dir === 'string' ? d.dir : '');
      if (typeof d.intervalH === 'number') setBackupIntervalH(d.intervalH);
      if (typeof d.keepN === 'number') setBackupKeepN(d.keepN);
      setBackupLastAt(d.lastAt || null);
      setBackupLastError(typeof d.lastError === 'string' ? d.lastError : '');
      setBackupFiles(Array.isArray(d.files) ? d.files : []);
    } catch { /* usa los valores por defecto */ }
  };

  const loadAlertSettings = async () => {
    try {
      const res = await localDb.settings.get('');
      const all = res?.data || {};
      if (typeof all.alerts_enabled === 'boolean') setAlertsEnabled(all.alerts_enabled);
      if (typeof all.alert_expiry_days === 'number') setAlertExpiryDays(all.alert_expiry_days);
      if (typeof all.alert_license_days === 'number') setAlertLicenseDays(all.alert_license_days);
    } catch { /* usa los valores por defecto */ }
  };

  useEffect(() => {
    if (user) {
      loadCajas();
      fetchPriceLists();
      loadShiftSettings();
      loadBackupStatus();
      loadAlertSettings();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleSaveAlertSettings = async () => {
    if (!user) return;
    const expiry = Number(alertExpiryDays);
    const lic = Number(alertLicenseDays);
    if (!Number.isInteger(expiry) || expiry < 1 || expiry > 90) {
      toast.error('Vencimiento debe ser un entero entre 1 y 90 días');
      return;
    }
    if (!Number.isInteger(lic) || lic < 1 || lic > 90) {
      toast.error('Licencia debe ser un entero entre 1 y 90 días');
      return;
    }
    const r1 = await localDb.settings.set('alerts_enabled', alertsEnabled);
    const r2 = await localDb.settings.set('alert_expiry_days', expiry);
    const r3 = await localDb.settings.set('alert_license_days', lic);
    const err = r1.error || r2.error || r3.error;
    if (err) {
      toast.error(err.message || 'Error al guardar las alertas');
      return;
    }
    toast.success('Alertas configuradas');
  };

  const handleSaveBackupSettings = async () => {
    if (!user) return;
    const intervalH = Number(backupIntervalH);
    const keepN = Number(backupKeepN);
    if (!Number.isInteger(intervalH) || intervalH < 1 || intervalH > 720) {
      toast.error('El intervalo debe ser un número entero entre 1 y 720 horas');
      return;
    }
    if (!Number.isInteger(keepN) || keepN < 1 || keepN > 50) {
      toast.error('Conservar debe ser un número entero entre 1 y 50 copias');
      return;
    }
    const dir = backupDir.trim();
    const r1 = await localDb.settings.set('backup_dir', dir);
    const r2 = await localDb.settings.set('backup_interval_h', intervalH);
    const r3 = await localDb.settings.set('backup_keep_n', keepN);
    const err = r1.error || r2.error || r3.error;
    if (err) {
      toast.error(err.message || 'Error al guardar la configuración de respaldo');
      return;
    }
    await loadBackupStatus();
    toast.success('Configuración de respaldo guardada');
  };

  const handleBackupNow = async () => {
    if (!user || backupBusy) return;
    setBackupBusy(true);
    try {
      const res = await localDb.backup.now();
      if (res.error) {
        toast.error(res.error.message || 'No se pudo crear el respaldo');
      } else {
        toast.success(`Respaldo creado: ${res.data?.file || ''}`);
        await loadBackupStatus();
      }
    } catch {
      toast.error('No se pudo crear el respaldo');
    }
    setBackupBusy(false);
  };

  const handleSelectBackupFolder = async () => {
    try {
      const w = window as any;
      const picked = w?.desktop?.selectFolder ? await w.desktop.selectFolder() : null;
      if (typeof picked === 'string' && picked.trim()) setBackupDir(picked.trim());
    } catch { /* sin diálogo nativo: editar la ruta a mano */ }
  };

  const handleBackupRestore = async () => {
    if (!user || !backupRestoreFile || backupBusy) return;
    setBackupBusy(true);
    try {
      const res = await localDb.backup.restore(backupRestoreFile);
      if (res.error) {
        toast.error(res.error.message || 'No se pudo restaurar la copia');
      } else {
        toast.success(`Restaurado desde ${res.data?.restoredFrom || ''}. Recargando…`);
        setTimeout(() => window.location.reload(), 1200);
      }
    } catch {
      toast.error('No se pudo restaurar la copia');
    }
    setBackupRestoreFile(null);
    setBackupBusy(false);
  };

  const handleSaveShiftSettings = async () => {
    if (!user) return;
    const cutoff = Number(shiftCutoffHour);
    if (!Number.isInteger(cutoff) || cutoff < 0 || cutoff > 23) {
      toast.error('La hora de corte debe ser un número entre 0 y 23');
      return;
    }
    const res1 = await localDb.settings.set('double_shift_enabled', doubleShiftEnabled);
    if (res1.error) {
      toast.error(res1.error.message || 'Error al guardar la configuración de turnos');
      return;
    }
    const res2 = await localDb.settings.set('shift_cutoff_hour', cutoff);
    if (res2.error) {
      toast.error(res2.error.message || 'Error al guardar la configuración de turnos');
      return;
    }
    toast.success('Configuración de turnos guardada');
  };

  const handleAddCaja = async () => {
    const name = newCajaName.trim();
    if (!name) {
      toast.error('Ingrese un nombre para la caja');
      return;
    }
    if (!user) return;
    const { error } = await localDb.from('cajas').insert({ user_id: user.id, name, is_active: 1 });
    if (error) {
      toast.error(error.message || 'Error al crear la caja');
      return;
    }
    setNewCajaName('');
    await loadCajas();
    toast.success('Caja creada');
  };

  const handleToggleCaja = async (id: string, isActive: boolean) => {
    const { error } = await localDb.from('cajas').update({ is_active: isActive ? 1 : 0 }).eq('id', id);
    if (error) {
      toast.error(error.message || 'Error al actualizar la caja');
      return;
    }
    await loadCajas();
  };

  const handleDeleteCaja = async (id: string) => {
    const { error } = await localDb.from('cajas').delete().eq('id', id);
    if (error) {
      toast.error(error.message || 'Error al eliminar la caja');
      return;
    }
    await loadCajas();
    toast.success('Caja eliminada');
  };

  const resetListForm = () => {
    setListName('');
    setListDefault(false);
    setListRoles([]);
    setEditingListId(null);
  };

  const handleSaveList = async () => {
    const res = await savePriceList({
      id: editingListId || undefined,
      name: listName,
      is_default: listDefault,
      role_ids: listRoles,
    });
    if (!res.success) {
      toast.error(res.error || 'No se pudo guardar la lista');
      return;
    }
    toast.success(editingListId ? 'Lista actualizada' : 'Lista creada');
    resetListForm();
  };

  const handleEditList = (list: any) => {
    setEditingListId(list.id);
    setListName(list.name || '');
    setListDefault(list.is_default === true || list.is_default === 1);
    setListRoles(Array.isArray(list.role_ids) ? list.role_ids : []);
  };

  const handleAddTable = async () => {
    const res = await addTable(tableName, tableZone);
    if (!res.success) {
      toast.error(res.error || 'No se pudo crear la mesa');
      return;
    }
    toast.success('Mesa creada');
    setTableName('');
    setTableZone('');
  };

  useEffect(() => {
    if (user) {
      setCurrencySettings({
        usdEnabled: user.usdEnabled ?? false,
        usdRate: user.usdRate ?? 320,
        eurEnabled: user.eurEnabled ?? false,
        eurRate: user.eurRate ?? 350,
        cupEnabled: true,
        cupTransferEnabled: user.cupTransferEnabled ?? false,
      });
      setFormData({
        name: user.name || '',
        businessName: user.businessName || '',
        generateTicket: user.generateTicket ?? false,
        ticketMessage: user.ticketMessage || '¡Gracias por su visita!',
        phone: user.phone || '',
        address: user.address || '',
        businessHours: user.businessHours || '',
        businessCode: user.businessCode || '',
      });
    }
  }, [user]);

  useEffect(() => {
    const buildMenuUrl = async () => {
      if (!user?.id) {
        setMenuUrl('');
        return;
      }
      try {
        const res = await localDb.meta();
        const ips: string[] = Array.isArray(res?.data?.ips) ? res.data.ips : [];
        const lan = ips.find((ip) => ip && !ip.startsWith('127.') && !ip.startsWith('0.') && ip !== '::1');
        if (lan) {
          setMenuUrl(`http://${lan}:${window.location.port}/menu?b=${user.id}`);
          return;
        }
      } catch { /* usa el fallback */ }
      setMenuUrl(`${window.location.origin}/menu?b=${user.id}`);
    };
    buildMenuUrl();
  }, [user?.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (isSubmitting) {
      return;
    }
    
    if (!user) return;
    if (!formData.name.trim()) {
      toast.error('El nombre no puede estar vacío');
      return;
    }
    if (formData.businessName && formData.businessName.trim().length > 100) {
      toast.error('El nombre del negocio es demasiado largo (máx. 100 caracteres)');
      return;
    }

    const hasFormChanges = formData.name !== user.name || 
      formData.businessName !== user.businessName ||
      formData.phone !== (user.phone || '') ||
      formData.address !== (user.address || '') ||
      formData.businessHours !== (user.businessHours || '') ||
      formData.businessCode !== (user.businessCode || '');

    if (!hasFormChanges) {
      toast.info('No hay cambios que guardar');
      return;
    }

    setIsSaving(true);
    setIsSubmitting(true);
    
    try {
      // Versión desktop local: los datos de perfil viven en user_session.
      const updateData: any = {
        name: formData.name,
        businessName: formData.businessName,
        phone: formData.phone,
        address: formData.address,
        businessHours: formData.businessHours,
        business_code: formData.businessCode.toUpperCase().trim(),
      };

    const { error } = await localDb
      .from('user_session')
      .update(updateData)
      .eq('id', user.id);

      if (error) {
        let errorMessage = 'Error al guardar la configuración';
        if (error.message.includes('row-level security')) {
          errorMessage = 'No tiene permisos para modificar estos datos';
        } else if (error.message.includes('duplicate')) {
          errorMessage = 'Ya existe un registro con estos datos';
        } else if (error.message.includes('network') || error.message.includes('fetch')) {
          errorMessage = 'Error de conexión con el servidor local';
        }
        if (import.meta.env.DEV) console.error('Error guardado:', errorMessage, error);
        toast.error(errorMessage);
        setIsSaving(false);
        setIsSubmitting(false);
      } else {
        try {
          await fetchUser();
        } catch (fetchError) {
          if (import.meta.env.DEV) console.warn('No se pudo recargar el usuario:', fetchError);
        }
        
        try {
          await useDatabaseStore.getState().logAction('settings', 'CONFIG', {
            changes: Object.keys(formData).filter(k => formData[k as keyof typeof formData] !== (user as any)?.[k]).join(', ')
          });
        } catch (logError) {
          if (import.meta.env.DEV) console.warn('No se pudo registrar la acción:', logError);
        }
        
        toast.success('Configuración guardada exitosamente');
        setIsSaving(false);
        setIsSubmitting(false);
      }
    } catch (err) {
      if (import.meta.env.DEV) console.error('Excepción en guardado:', err);
      toast.error('Error inesperado al guardar');
      setIsSaving(false);
      setIsSubmitting(false);
    }
  };

  const handleSaveSales = async () => {
    if (!user) return;
    if (currencySettings.usdEnabled) {
      const v = validateNumber(String(currencySettings.usdRate), { required: true, min: 1, fieldName: 'Tasa USD' });
      if (!v.isValid) { toast.error(v.error); return; }
    }
    if (currencySettings.eurEnabled) {
      const v = validateNumber(String(currencySettings.eurRate), { required: true, min: 1, fieldName: 'Tasa EUR' });
      if (!v.isValid) { toast.error(v.error); return; }
    }
    setIsSavingSales(true);
    try {
      const { error } = await localDb.from('user_session').update({
        generateTicket: formData.generateTicket,
        ticketMessage: formData.ticketMessage,
        usdEnabled: currencySettings.usdEnabled ? 1 : 0,
        usdRate: currencySettings.usdRate,
        eurEnabled: currencySettings.eurEnabled ? 1 : 0,
        eurRate: currencySettings.eurRate,
        cupTransferEnabled: currencySettings.cupTransferEnabled ? 1 : 0,
      }).eq('id', user.id);
      if (error) throw new Error(error.message);
      await fetchUser();
      await useDatabaseStore.getState().logAction('settings', 'CONFIG_VENTAS', { section: 'sales' }).catch(() => {});
      toast.success('Configuración de ventas guardada');
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo guardar la configuración de ventas');
    } finally {
      setIsSavingSales(false);
    }
  };

  const handleLicenseActivate = async () => {
    if (!licenseKey.trim()) {
      toast.error('Ingrese la clave de activación');
      return;
    }
    setActivating(true);
    const res = await activateLicense(licenseKey);
    setActivating(false);
    if (res.success) {
      toast.success('Licencia activada correctamente');
      setLicenseKey('');
      setShowLicenseModal(false);
      await fetchUser();
    } else {
      toast.error(res.error || 'Clave de activación inválida');
    }
  };

  const profileDirty = !!user && (
    formData.name !== user.name ||
    formData.businessName !== user.businessName ||
    formData.phone !== (user.phone || '') ||
    formData.address !== (user.address || '') ||
    formData.businessHours !== (user.businessHours || '') ||
    formData.businessCode !== (user.businessCode || '')
  );
  const salesDirty = !!user && (
    formData.generateTicket !== user.generateTicket ||
    formData.ticketMessage !== user.ticketMessage ||
    currencySettings.usdEnabled !== !!user.usdEnabled ||
    Number(currencySettings.usdRate) !== Number(user.usdRate ?? 0) ||
    currencySettings.eurEnabled !== !!user.eurEnabled ||
    Number(currencySettings.eurRate) !== Number(user.eurRate ?? 0) ||
    currencySettings.cupTransferEnabled !== !!user.cupTransferEnabled
  );

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!profileDirty && !salesDirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [profileDirty, salesDirty]);

  return (
    <>
      {(profileDirty || salesDirty) && (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-warning/40 bg-surface/95 px-4 py-3 shadow-xl backdrop-blur-md">
          <span className="text-sm text-text">
            Cambios sin guardar{profileDirty && salesDirty ? ' en perfil y ventas' : profileDirty ? ' en perfil' : ' en ventas'}.
          </span>
          {profileDirty && (
            <Button size="sm" variant="outline" onClick={() => (document.getElementById('settings-profile-form') as HTMLFormElement | null)?.requestSubmit()}>
              Guardar perfil
            </Button>
          )}
          {salesDirty && (
            <Button size="sm" onClick={handleSaveSales} disabled={isSavingSales}>
              Guardar ventas
            </Button>
          )}
        </div>
      )}
      <div className="space-y-6 max-w-7xl">
        <OfflineLimitBanner moduleName="Configuración" />
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold text-text">Configuración</h1>
          <p className="text-sm text-text-secondary">
            Administre su cuenta, preferencias y sistema
          </p>
        </div>

        {/* ============================================
            SECCIÓN 1: CUENTA Y PERFIL
            Grid de 2 columnas
            ============================================ */}
        <div className="grid gap-6 md:grid-cols-2">
          
          {/* 1.1 Estado de la Cuenta y Licencia */}
          <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
            <h2 className="text-lg font-semibold text-text mb-4 flex items-center gap-2">
              <Shield className="h-5 w-5 text-primary" />
              Estado de la Cuenta
            </h2>
            <div className="space-y-4 text-sm">
              <div className="flex justify-between items-center py-2 border-b border-border/50">
                <span className="text-text-secondary">Rol</span>
                <span className="font-medium text-text capitalize">{user?.role === 'owner' ? 'Dueño' : user?.role}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/50">
                <span className="text-text-secondary">Licencia</span>
                <div className="inline-flex items-center rounded-full border border-primary/50 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                  {user?.license?.status === 'active'
                    ? 'Activa'
                    : user?.license?.status === 'trialing'
                      ? 'Prueba Gratis'
                      : 'Vencida'}
                </div>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border/50">
                <span className="text-text-secondary">Código de negocio</span>
                <span className="font-mono font-medium tracking-widest text-primary">{user?.businessCode || '—'}</span>
              </div>
              {user?.license?.status === 'active' && user?.license?.validUntil && (
                <div className="flex justify-between items-center py-2 border-b border-border/50">
                  <span className="text-text-secondary">Válida hasta</span>
                  {esVitalicia(user.license.validUntil) ? (
                    <Badge variant="vitalicia">
                      <Crown className="h-3 w-3 text-primary" />
                      <span className="vitalicia-text">Licencia vitalicia</span>
                    </Badge>
                  ) : (
                    <span className="font-medium text-text">
                      {new Date(user.license.validUntil).toLocaleDateString('es-ES')} ({user.license.daysRemaining} días)
                    </span>
                  )}
                </div>
              )}
              {user?.license?.status === 'trialing' && (
                <>
                  <div className="flex justify-between items-center py-2 border-b border-border/50">
                    <span className="text-text-secondary">Fin de prueba</span>
                    <span className="font-medium text-text">
                      {user.license.trialEndsAt
                        ? `${new Date(user.license.trialEndsAt).toLocaleDateString('es-ES')} (${user.license.daysRemaining} días)`
                        : '—'}
                    </span>
                  </div>
                  <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-text-secondary">
                    Al vencer la prueba necesita activar su licencia. Coordine el pago mensual de{' '}
                    <strong>$15 USD</strong> con el vendedor (+53 54523884) y active con su clave.
                  </div>
                </>
              )}
              {user?.license?.status === 'expired' && (
                <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-xs text-text-secondary">
                  Su licencia está vencida: la app está en modo solo-lectura. Coordine el pago mensual con el
                  vendedor (+53 54523884) para recibir su clave de activación.
                </div>
              )}
              <button
                onClick={() => setShowLicenseModal(true)}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-primary/10 border border-primary/30 px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/20"
              >
                <KeyRound className="h-4 w-4" />
                Activar / renovar licencia
              </button>
              {user?.license?.isDeveloper && (
                <Link
                  to="/dashboard/license"
                  className="w-full flex items-center justify-center gap-2 rounded-lg border border-border/50 bg-surface-hover/50 px-3 py-2 text-sm font-medium text-text transition-colors hover:border-primary/30 hover:text-primary"
                >
                  <KeyRound className="h-4 w-4" />
                  Gestión avanzada de licencia
                </Link>
              )}
            </div>
          </div>

          {/* 1.2 Perfil del Usuario */}
          <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
            <h2 className="text-lg font-semibold text-text mb-4 flex items-center gap-2">
              <User className="h-5 w-5 text-primary" />
              Perfil del Usuario
            </h2>
            <form id="settings-profile-form" onSubmit={handleSave} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="name" className="text-xs">Nombre</Label>
                  <Input 
                    id="name" 
                    value={formData.name}
                    onChange={e => setFormData(prev => ({...prev, name: e.target.value}))}
                    maxLength={100}
                    className="h-9"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="businessName" className="text-xs">Negocio</Label>
                <Input 
                  id="businessName" 
                  value={formData.businessName}
                  onChange={e => setFormData(prev => ({...prev, businessName: e.target.value}))}
                  maxLength={100}
                  className="h-9"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="phone" className="text-xs">Teléfono</Label>
                  <Input 
                    id="phone" 
                    value={formData.phone}
                    onChange={e => setFormData(prev => ({...prev, phone: e.target.value}))}
                    placeholder="+53..."
                    maxLength={20}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="businessHours" className="text-xs">Horario</Label>
                  <Input 
                    id="businessHours" 
                    value={formData.businessHours}
                    onChange={e => setFormData(prev => ({...prev, businessHours: e.target.value}))}
                    placeholder="Lun-Vie: 9am-6pm"
                    maxLength={100}
                    className="h-9"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="address" className="text-xs">Dirección</Label>
                <Input 
                  id="address" 
                  value={formData.address}
                  onChange={e => setFormData(prev => ({...prev, address: e.target.value}))}
                  placeholder="Calle 123, Ciudad"
                  maxLength={200}
                  className="h-9"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="businessCode" className="text-xs">Código de Acceso</Label>
                <Input 
                  id="businessCode" 
                  value={formData.businessCode}
                  onChange={e => setFormData(prev => ({...prev, businessCode: e.target.value.toUpperCase().trim()}))}
                  placeholder="micafe"
                  maxLength={30}
                  className="h-9"
                />
                <p className="text-xs text-text-secondary">Para empleados con PIN</p>
              </div>

              <div className="pt-2">
                <Button type="submit" size="sm" className="gap-2" disabled={isOffline || isSaving || isSubmitting} title={isOffline ? offlineMessage : undefined}>
                  <Save className="h-3 w-3" />
                  {isSaving ? 'Guardando...' : 'Guardar'}
                  {isOffline && <WifiOff className="h-3 w-3 ml-1 opacity-60" />}
                </Button>
              </div>
            </form>
          </div>
        </div>

        {/* ============================================
            SECCIÓN 2: VENTAS Y PUNTO DE VENTA
            Card completo con sub-secciones
            ============================================ */}
        <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-text flex items-center gap-2">
              <ShoppingCart className="h-5 w-5 text-primary" />
              Ventas y Punto de Venta
            </h2>
            <Button size="sm" onClick={handleSaveSales} disabled={isOffline || isSavingSales} className="gap-2">
              <Save className="h-4 w-4" />
              {isSavingSales ? 'Guardando...' : 'Guardar ventas'}
            </Button>
          </div>
          
          <div className="grid gap-6 lg:grid-cols-3">
            {/* 2.1 Ticket */}
            <div className="space-y-4">
              <h3 className="font-medium text-text flex items-center gap-2">
                <Printer className="h-4 w-4 text-text-secondary" />
                Ticket
              </h3>
              <div className="flex items-center justify-between p-3 bg-bg/50 rounded-lg">
                <div className="space-y-0.5">
                  <Label className="text-sm">Generar ticket</Label>
                  <p className="text-xs text-text-secondary">Después de cada venta</p>
                </div>
                <Switch
                  checked={formData.generateTicket}
                  onCheckedChange={(checked) => setFormData(prev => ({...prev, generateTicket: checked}))}
                />
              </div>
              {formData.generateTicket && (
                <div className="space-y-1">
                  <Label className="text-xs">Mensaje del ticket</Label>
                  <Input 
                    value={formData.ticketMessage}
                    onChange={e => setFormData(prev => ({...prev, ticketMessage: e.target.value}))}
                    maxLength={100}
                    className="h-10 sm:h-8"
                  />
                </div>
              )}
            </div>

            {/* 2.2 Monedas */}
            <div className="space-y-4">
              <h3 className="font-medium text-text flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-text-secondary" />
                Monedas
              </h3>
              <div className="space-y-2">
                <div className="flex items-center justify-between p-2 bg-bg/50 rounded-lg">
                  <Label className="text-sm">USD</Label>
                  <Switch
                    checked={currencySettings.usdEnabled}
                    onCheckedChange={(checked) => setCurrencySettings(prev => ({...prev, usdEnabled: checked}))}
                  />
                </div>
                {currencySettings.usdEnabled && (
                  <Input 
                    type="number"
                    min="1"
                    value={currencySettings.usdRate}
                    onChange={e => setCurrencySettings(prev => ({...prev, usdRate: Number(e.target.value)}))}
                    className="h-10 sm:h-8 text-sm"
                    placeholder="Tasa USD→CUP"
                  />
                )}
                <div className="flex items-center justify-between p-2 bg-bg/50 rounded-lg">
                  <Label className="text-sm">EUR</Label>
                  <Switch
                    checked={currencySettings.eurEnabled}
                    onCheckedChange={(checked) => setCurrencySettings(prev => ({...prev, eurEnabled: checked}))}
                  />
                </div>
                {currencySettings.eurEnabled && (
                  <Input 
                    type="number"
                    min="1"
                    value={currencySettings.eurRate}
                    onChange={e => setCurrencySettings(prev => ({...prev, eurRate: Number(e.target.value)}))}
                    className="h-10 sm:h-8 text-sm"
                    placeholder="Tasa EUR→CUP"
                  />
                )}
                <div className="flex items-center justify-between p-2 bg-bg/50 rounded-lg">
                  <Label className="text-sm">CUP Transferencia</Label>
                  <Switch
                    checked={currencySettings.cupTransferEnabled}
                    onCheckedChange={(checked) => setCurrencySettings(prev => ({...prev, cupTransferEnabled: checked}))}
                  />
                </div>
              </div>
            </div>

            {/* 2.3 Menú Digital */}
            <div className="space-y-4">
              <h3 className="font-medium text-text flex items-center gap-2">
                <QrCode className="h-4 w-4 text-text-secondary" />
                Menú Digital
              </h3>
              <div className="bg-bg/50 rounded-lg p-3 space-y-3">
                {user?.id && (
                  <>
                    <div className="flex justify-center">
                      <div id="qr-code" className="bg-white p-2 rounded-lg max-w-full overflow-hidden">
                        <QRCode
                          value={menuUrl}
                          size={Math.min(120, window.innerWidth - 100)}
                          level="H"
                        />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={menuUrl}
                        className="h-7 text-xs font-mono"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2"
                        onClick={() => {
                          if (user?.id) {
                            navigator.clipboard.writeText(menuUrl);
                            toast.success('Copiado');
                          }
                        }}
                      >
                        <Copy className="h-3 w-3" />
                      </Button>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full h-7"
                      onClick={() => {
                        const svg = document.querySelector('#qr-code svg') as SVGElement;
                        if (svg) {
                          const svgData = new XMLSerializer().serializeToString(svg);
                          const canvas = document.createElement('canvas');
                          const ctx = canvas.getContext('2d');
                          const img = new Image();
                          const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
                          const url = URL.createObjectURL(svgBlob);
                          img.onload = () => {
                            canvas.width = 200;
                            canvas.height = 200;
                            ctx?.drawImage(img, 0, 0, 200, 200);
                            const link = document.createElement('a');
                            link.href = canvas.toDataURL('image/png');
                            link.download = 'menu-qr.png';
                            link.click();
                            toast.success('QR descargado');
                          };
                          img.src = url;
                        }
                      }}
                    >
                      <Download className="h-3 w-3 mr-1" />
                      Descargar
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ============================================
            SECCIÓN 3: PUNTOS DE VENTA (CAJAS)
            ============================================ */}
        <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
          <h2 className="text-lg font-semibold text-text mb-4 flex items-center gap-2">
            <Store className="h-5 w-5 text-primary" />
            Puntos de Venta (Cajas)
          </h2>
          <p className="text-sm text-text-secondary mb-4">
            Registre cada caja o punto de cobro del local. Cada dispositivo elige su caja al conectar por
            WiFi a la PC servidor, y las ventas quedan etiquetadas con esa caja para los reportes.
          </p>

          <div className="flex gap-2 mb-4">
            <Input
              value={newCajaName}
              onChange={(e) => setNewCajaName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleAddCaja(); }}
              placeholder="Caja 1"
              maxLength={40}
              className="h-8 w-36 shrink-0"
            />
            <Button onClick={handleAddCaja} className="h-8 gap-2 shrink-0">
              <Plus className="h-4 w-4" />
              Agregar
            </Button>
          </div>

          {loadingCajas ? (
            <p className="text-sm text-text-secondary">Cargando...</p>
          ) : cajas.length === 0 ? (
            <p className="text-sm text-text-secondary bg-bg/50 rounded-lg p-3">
              Aún no hay cajas registradas. Cree su primera caja para empezar a etiquetar ventas por punto de venta.
            </p>
          ) : (
            <div className="space-y-2">
              {cajas.map((caja) => (
                <div key={caja.id} className="flex items-center justify-between p-3 bg-bg/50 rounded-lg">
                  <div className="flex items-center gap-2">
                    <Store className="h-4 w-4 text-text-secondary" />
                    <span className="font-medium text-text">{caja.name}</span>
                    <Badge variant={caja.is_active ? 'success' : 'outline'}>
                      {caja.is_active ? 'Activa' : 'Inactiva'}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={!!caja.is_active}
                      onCheckedChange={(v) => handleToggleCaja(caja.id, !!v)}
                    />
                    <Button variant="ghost" size="icon" onClick={() => setCajaToDelete(caja)} title="Eliminar">
                      <Trash2 className="h-4 w-4 text-danger" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <ConfirmDialog
          isOpen={!!cajaToDelete}
          onClose={() => setCajaToDelete(null)}
          onConfirm={() => {
            if (cajaToDelete) handleDeleteCaja(cajaToDelete.id);
            setCajaToDelete(null);
          }}
          title="Eliminar punto de venta"
          description={`¿Seguro que deseas eliminar el punto de venta "${cajaToDelete?.name || ''}"? Las ventas ya registradas conservan su referencia.`}
          confirmLabel="Eliminar"
          cancelLabel="Cancelar"
        />

        {/* ============================================
            SECCIÓN 3.4: LISTAS DE PRECIOS (spec 009)
            ============================================ */}
        <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
          <h2 className="text-lg font-semibold text-text mb-1 flex items-center gap-2">
            <DollarSign className="h-5 w-5 text-primary" />
            Listas de precios
          </h2>
          <p className="mb-4 text-xs text-text-secondary">
            Cada rol usa una lista fija en Ventas. Si un producto no tiene precio en esa lista, se usa su precio base.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="price_list_name">Nombre de la lista</Label>
              <Input
                id="price_list_name"
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                placeholder="Ej: Minorista, Mayorista"
              />
            </div>
            <div className="flex items-end gap-3">
              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={listDefault}
                  onChange={(e) => setListDefault(e.target.checked)}
                />
                Predeterminada
              </label>
              <Button id="price_list_save" onClick={handleSaveList} disabled={!listName.trim()}>
                {editingListId ? 'Guardar' : 'Crear lista'}
              </Button>
              {editingListId && (
                <Button variant="outline" onClick={resetListForm}>Cancelar</Button>
              )}
            </div>
          </div>

          <div className="mt-4">
            <p className="text-xs text-text-secondary mb-2">Roles que usan esta lista:</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {roles.map((role) => (
                <label key={role.id} className="flex items-center gap-1.5 text-xs text-text">
                  <input
                    id={`price_role_${role.id}`}
                    type="checkbox"
                    checked={listRoles.includes(role.id)}
                    onChange={() => setListRoles(prev =>
                      prev.includes(role.id) ? prev.filter(id => id !== role.id) : [...prev, role.id]
                    )}
                  />
                  {role.name}
                </label>
              ))}
              {roles.length === 0 && <span className="text-xs text-text-secondary">No hay roles configurados.</span>}
            </div>
          </div>

          <div className="mt-5 space-y-2">
            {priceLists.length === 0 ? (
              <p className="text-sm text-text-secondary">Aún no hay listas de precios.</p>
            ) : (
              priceLists.map((list) => (
                <div key={list.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-bg px-3 py-2">
                  <div>
                    <p className="text-sm text-text">
                      {list.name}
                      {(list.is_default === true || list.is_default === 1) && (
                        <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-primary">
                          Predeterminada
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-text-secondary">
                      Roles: {(list.role_ids || []).map(id => roles.find(r => r.id === id)?.name || id).join(', ') || 'ninguno'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" onClick={() => handleEditList(list)} title="Editar lista" aria-label={`Editar lista ${list.name}`}>
                      <Settings className="h-4 w-4" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setListToDelete(list)} title="Eliminar lista" aria-label={`Eliminar lista ${list.name}`}>
                      <Trash2 className="h-4 w-4 text-danger" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <ConfirmDialog
          isOpen={!!listToDelete}
          onClose={() => setListToDelete(null)}
          onConfirm={async () => {
            if (listToDelete) {
              const res = await deletePriceList(listToDelete.id);
              if (!res.success) toast.error(res.error || 'No se pudo eliminar la lista');
              else toast.success('Lista eliminada');
            }
            setListToDelete(null);
          }}
          title="Eliminar lista de precios"
          description={`¿Seguro que deseas eliminar la lista "${listToDelete?.name || ''}"? Los precios asociados se borrarán.`}
          confirmLabel="Eliminar"
          cancelLabel="Cancelar"
        />

        {/* ============================================
            SECCIÓN 3.45: MESAS (comandas a cocina)
            ============================================ */}
        <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
          <h2 className="text-lg font-semibold text-text mb-1 flex items-center gap-2">
            <Store className="h-5 w-5 text-primary" />
            Mesas (comandas a cocina)
          </h2>
          <p className="mb-4 text-xs text-text-secondary">
            Cree las mesas del salón. En Ventas podrá enviar la comanda a la pantalla de Cocina.
          </p>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="table_name">Nombre de la mesa</Label>
              <Input
                id="table_name"
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                placeholder="Ej: Mesa 1"
              />
            </div>
            <div>
              <Label htmlFor="table_zone">Zona (opcional)</Label>
              <Input
                id="table_zone"
                value={tableZone}
                onChange={(e) => setTableZone(e.target.value)}
                placeholder="Ej: Salón, Terraza"
              />
            </div>
            <div className="flex items-end">
              <Button onClick={handleAddTable} disabled={!tableName.trim()}>
                <Plus className="mr-2 h-4 w-4" />
                Crear mesa
              </Button>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {tables.length === 0 ? (
              <p className="text-sm text-text-secondary">Aún no hay mesas registradas.</p>
            ) : (
              tables.map(table => (
                <div key={table.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg px-3 py-2">
                  <div>
                    <p className="text-sm text-text">{table.name}</p>
                    <p className="text-xs text-text-secondary">{table.zone || 'Sin zona'}</p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setTableToDelete(table)} title="Eliminar mesa" aria-label={`Eliminar mesa ${table.name}`}>
                    <Trash2 className="h-4 w-4 text-danger" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>

        <ConfirmDialog
          isOpen={!!tableToDelete}
          onClose={() => setTableToDelete(null)}
          onConfirm={async () => {
            if (tableToDelete) {
              const res = await deleteTable(tableToDelete.id);
              if (!res.success) toast.error(res.error || 'No se pudo eliminar la mesa');
              else toast.success('Mesa eliminada');
            }
            setTableToDelete(null);
          }}
          title="Eliminar mesa"
          description={`¿Seguro que deseas eliminar "${tableToDelete?.name || ''}"?`}
          confirmLabel="Eliminar"
          cancelLabel="Cancelar"
        />

        {/* ============================================
            SECCIÓN 3.5: TURNOS (DOBLE TURNO OPCIONAL)
            ============================================ */}
        <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
          <h2 className="text-lg font-semibold text-text mb-4 flex items-center gap-2">
            <Clock className="h-5 w-5 text-primary" />
            Turnos (Doble Turno)
          </h2>
          <p className="text-sm text-text-secondary mb-4">
            Opcional: habilite dos turnos al día (dos cierres de caja, uno por turno). Si lo apaga,
            todo funciona como un solo turno, como hasta ahora.
          </p>

          <div className="flex items-center justify-between p-3 bg-bg/50 rounded-lg mb-4">
            <div className="space-y-0.5">
              <Label className="text-sm">Doble turno</Label>
              <p className="text-xs text-text-secondary">Permite 2 cierres de caja por día (Turno 1 y Turno 2)</p>
            </div>
            <Switch
              checked={doubleShiftEnabled}
              onCheckedChange={(v) => {
                setDoubleShiftEnabled(!!v);
                // Apagar persiste de inmediato (el botón solo está disponible encendido).
                if (!v) {
                  localDb.settings.set('double_shift_enabled', false).catch(() => {});
                  toast.success('Doble turno desactivado');
                }
              }}
            />
          </div>

          {doubleShiftEnabled && (
            <div className="space-y-1 mb-4">
              <Label className="text-xs">Hora de corte</Label>
              <Input
                type="number"
                min={0}
                max={23}
                value={shiftCutoffHour}
                onChange={(e) => setShiftCutoffHour(Number(e.target.value))}
                className="h-9 w-36"
              />
              <p className="text-xs text-text-secondary">
                Ventas hasta esta hora → Turno 1; a partir de esta hora → Turno 2 (ej. 15 = corte a las 15:00).
              </p>
            </div>
          )}

          {doubleShiftEnabled && (
            <Button onClick={handleSaveShiftSettings} className="gap-2">
              <Save className="h-4 w-4" />
              Aplicar configuración de turnos
            </Button>
          )}
        </div>

        {/* ============================================
            SECCIÓN 3.6: RESPALDO DE LA BASE DE DATOS (spec 002)
            ============================================ */}
        <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
          <h2 className="text-lg font-semibold text-text mb-4 flex items-center gap-2">
            <Download className="h-5 w-5 text-primary" />
            Respaldo de Datos
          </h2>
          <p className="text-sm text-text-secondary mb-4">
            Copias automáticas de la base de datos en tu equipo o en una memoria USB.
            Ante un apagón o un disco dañado, restaura una copia y sigue trabajando.
          </p>

          <div className="mb-4 rounded-lg border border-border/50 bg-bg/40 p-3 text-sm">
            <p className="text-text-secondary">Último respaldo</p>
            <p className="mt-0.5 font-medium text-text">
              {backupLastAt ? new Date(backupLastAt).toLocaleString('es-ES') : 'Aún no hay respaldos'}
            </p>
            {backupLastError ? (
              <p className="mt-1 text-xs text-danger">Último error: {backupLastError}</p>
            ) : null}
          </div>

          <div className="space-y-1 mb-4">
            <Label className="text-xs">Carpeta de respaldos</Label>
            <div className="flex gap-2">
              <Input
                value={backupDir}
                onChange={(e) => setBackupDir(e.target.value)}
                placeholder="Vacío = carpeta de datos de la app (vale una ruta de USB)"
                className="h-9 flex-1"
              />
              <Button variant="outline" onClick={handleSelectBackupFolder} className="h-9 shrink-0">
                Examinar…
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="space-y-1">
              <Label className="text-xs">Cada (horas)</Label>
              <Input
                type="number"
                min={1}
                max={720}
                value={backupIntervalH}
                onChange={(e) => setBackupIntervalH(Number(e.target.value))}
                className="h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Conservar (copias)</Label>
              <Input
                type="number"
                min={1}
                max={50}
                value={backupKeepN}
                onChange={(e) => setBackupKeepN(Number(e.target.value))}
                className="h-9"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            <Button onClick={handleSaveBackupSettings} className="gap-2">
              <Save className="h-4 w-4" />
              Aplicar respaldo
            </Button>
            <Button variant="outline" onClick={handleBackupNow} disabled={backupBusy} className="gap-2">
              <Download className="h-4 w-4" />
              {backupBusy ? 'Respaldando…' : 'Respaldar ahora'}
            </Button>
          </div>

          {backupFiles.length > 0 && (
            <div className="space-y-1">
              <Label className="text-xs">Copias disponibles (clic para restaurar)</Label>
              <div className="max-h-40 overflow-y-auto rounded-lg border border-border/50">
                {backupFiles.map((f) => (
                  <button
                    key={f.file}
                    onClick={() => setBackupRestoreFile(f.file)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-surface-hover"
                  >
                    <span className="truncate font-mono text-text">{f.file}</span>
                    <span className="shrink-0 text-text-secondary">
                      {(f.size / 1024).toFixed(0)} KB · {new Date(f.mtimeMs).toLocaleString('es-ES')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <ConfirmDialog
          isOpen={!!backupRestoreFile}
          onClose={() => setBackupRestoreFile(null)}
          onConfirm={handleBackupRestore}
          title="Restaurar respaldo"
          description={`¿Restaurar "${backupRestoreFile || ''}"? Se guardará una copia del estado actual y la aplicación se recargará con los datos de la copia.`}
          confirmLabel="Restaurar"
          cancelLabel="Cancelar"
        />

        {/* ============================================
            SECCIÓN 3.7: ALERTAS LOCALES (spec 006)
            ============================================ */}
        <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
          <h2 className="text-lg font-semibold text-text mb-4 flex items-center gap-2">
            <Bell className="h-5 w-5 text-primary" />
            Alertas
          </h2>
          <p className="text-sm text-text-secondary mb-4">
            Avisos en tu equipo sobre stock bajo, vencimientos próximos y licencia
            por vencer. Todo local, sin internet.
          </p>

          <div className="flex items-center justify-between p-3 bg-bg/50 rounded-lg mb-4">
            <div className="space-y-0.5">
              <Label className="text-sm">Alertas activadas</Label>
              <p className="text-xs text-text-secondary">Notificación al abrir la app y resumen en Almacén</p>
            </div>
            <Switch
              checked={alertsEnabled}
              onCheckedChange={(v) => {
                setAlertsEnabled(!!v);
                if (!v) {
                  localDb.settings.set('alerts_enabled', false).catch(() => {});
                  toast.success('Alertas desactivadas');
                }
              }}
            />
          </div>

          {alertsEnabled && (
            <>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="space-y-1">
                  <Label className="text-xs">Vence en (días)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={90}
                    value={alertExpiryDays}
                    onChange={(e) => setAlertExpiryDays(Number(e.target.value))}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Licencia avisa (días)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={90}
                    value={alertLicenseDays}
                    onChange={(e) => setAlertLicenseDays(Number(e.target.value))}
                    className="h-9"
                  />
                </div>
              </div>
              <Button onClick={handleSaveAlertSettings} className="gap-2">
                <Save className="h-4 w-4" />
                Aplicar alertas
              </Button>
            </>
          )}
        </div>

        {/* ============================================
            SECCIÓN 4: CONTROL DE ACCESO
            Card completo
            ============================================ */}
        <div className="rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm p-6 shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
          <h2 className="text-lg font-semibold text-text mb-4 flex items-center gap-2">
            <Lock className="h-5 w-5 text-primary" />
            Control de Acceso
          </h2>
          <AccessPinsConfig />
        </div>

        </div>

        {/* ============================================
            MODAL: ACTIVAR / RENOVAR LICENCIA
            ============================================ */}
        {showLicenseModal && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" onClick={() => !activating && setShowLicenseModal(false)}>
            <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="mb-4 flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15">
                    <KeyRound className="h-6 w-6 text-primary" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-text">Activar / renovar licencia</h3>
                    <p className="text-sm text-text-secondary">Ingrese su clave de activación</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowLicenseModal(false)}
                  disabled={activating}
                  className="text-text-secondary hover:text-text transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mb-4 rounded-lg border border-border/50 bg-bg/40 p-3 text-sm text-text-secondary">
                <p className="font-medium text-text">Código de negocio</p>
                <p className="mt-1 text-xl font-bold tracking-widest text-primary">{user?.businessCode || '—'}</p>
                <p className="mt-1 text-xs">
                  Coordine el pago mensual de <strong>$15 USD</strong> con el vendedor (+53 54523884) y
                  envíe este código para recibir su clave.
                </p>
              </div>

              <label className="mb-1 block text-sm font-medium text-text">Clave de activación</label>
              <input
                value={licenseKey}
                onChange={(e) => setLicenseKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleLicenseActivate();
                  }
                }}
                placeholder="XXXXX XXXXX XXXXX XXXXX"
                autoFocus
                className="w-full rounded-lg border border-border bg-bg px-3 py-2.5 text-sm text-text outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 placeholder:text-text-secondary/60"
              />

              <div className="mt-5 flex items-center justify-end gap-3">
                <button
                  onClick={() => setShowLicenseModal(false)}
                  disabled={activating}
                  className="rounded-lg px-4 py-2 text-sm font-medium text-text-secondary hover:text-text transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleLicenseActivate}
                  disabled={activating}
                  className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-bg transition-colors hover:bg-primary/90 disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" />
                  {activating ? 'Activando...' : 'Activar'}
                </button>
              </div>
            </div>
          </div>
        )}

      </>
    );
  }
