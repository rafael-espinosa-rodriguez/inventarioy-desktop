import React, { useState, useEffect, useRef } from 'react';
import { useDatabaseStore } from '../../store/dbStore';
import { useAuthStore } from '../../store/authStore';
import { Plus, Minus, Trash2, ShoppingCart, CreditCard, Search, X, DollarSign, User, PlusCircle, Users, Loader2, Printer, AlertCircle, ChevronDown, Info, ScanLine, Camera, Undo2, Ban, FileDown, Banknote } from 'lucide-react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { NumberInput } from '../../components/ui/NumberInput';
import { toast } from 'sonner';
import { validateNumber, getNumberFromString, exportToExcel, exportReportPdf, isActive } from '../../lib/utils';
import { isDateClosed } from '../../lib/dateUtils';
import { localDb } from '../../lib/db/localClient';
import { convertUnit, getCompatibleUnits, getUnitType, normalizeUnit, UNIT_LABELS, type UnitAbbrev } from '../../lib/unitConversion';
import { formatNumber } from '../../lib/formatNumber';
import { storageUrl } from '../../lib/imageUtils';
import TicketView from './TicketView';

type PaymentField = 'efectivo' | 'transferencia' | 'usd' | 'eur';
type PaymentValues = Record<PaymentField, number>;

function calculateFieldMax(
  field: PaymentField,
  values: PaymentValues,
  totalCUP: number,
  usdRate: number,
  eurRate: number,
  cupTransferEnabled: boolean,
  usdEnabled: boolean,
  eurEnabled: boolean
): number {
  if (totalCUP <= 0) return 0;
  const othersCUP =
    (Number(field !== 'efectivo' ? values.efectivo : 0) || 0) +
    (Number(field !== 'transferencia' && cupTransferEnabled ? values.transferencia : 0) || 0) +
    (Number(field !== 'usd' && usdEnabled ? values.usd : 0) || 0) * (usdRate || 0) +
    (Number(field !== 'eur' && eurEnabled ? values.eur : 0) || 0) * (eurRate || 0);
  const remainingCUP = Math.max(0, totalCUP - othersCUP);
  const rate =
    field === 'efectivo' ? 1 :
    field === 'transferencia' ? (cupTransferEnabled ? 1 : 0) :
    field === 'usd' ? (usdEnabled ? usdRate : 0) :
    (eurEnabled ? eurRate : 0);
  if (rate <= 0) return 0;
  return Math.round((remainingCUP / rate) * 1e6) / 1e6;
}

function showPaymentClampWarning(raw: number, clamped: number) {
  if (raw - clamped > 0.000001) {
    toast.warning(`Máximo permitido: $${formatNumber(clamped, 6)}`, { duration: 2000 });
  }
}

function getUnitStep(unit: string | undefined, isRecipe?: boolean): number {
  if (isRecipe) return 1;
  if (!unit) return 1;
  const u = unit.trim().toLowerCase();
  if (u === 'u' || u === 'und' || u === 'unidad' || u === 'unidades' || u === 'pz' || u === 'pza' || u === 'pzas' || u === 'pieza' || u === 'piezas') {
    return 1;
  }
  return 0.01;
}

function getUnitMin(unit: string | undefined, isRecipe?: boolean): number {
  return getUnitStep(unit, isRecipe) === 1 ? 1 : 0.001;
}

export default function SalesView() {
  const { user } = useAuthStore();
  const { products, recipes, employees, sales, dailyClosings, pendingAccounts, transitItems, priceLists, productPrices, resolvePriceListForRole, verifiedRole, tables, kitchenOrders, kitchenOrderItems, sendKitchenOrder, fetchKitchenData, addSale, voidSale, returnSale, addCashMovement, createDailyClosing, getDailyClosings, createPendingAccount, addItemsToPendingAccount, chargePendingAccount, getPendingAccounts, togglePendingAccountType, updatePendingAccountItems, logAction, forceRefreshData } = useDatabaseStore();
  
  const activeProducts = products.filter(isActive);

  const today = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
  const [closingDate, setClosingDate] = useState(today);
  const [doubleShiftEnabled, setDoubleShiftEnabled] = useState(false);
  const [shiftCutoffHour, setShiftCutoffHour] = useState(15);
  // "now" fuerza re-render periódico para que el turno actual cambie solo al
  // cruzar la hora de corte (sin que el cajero haga nada).
  const [now, setNow] = useState(() => new Date());
  const [searchTerm, setSearchTerm] = useState('');
  const [saleType, setSaleType] = useState<'SALON' | 'DOMICILIO' | 'BAR' | 'VENTA_RAPIDA'>('SALON');
  const [employeeId, setEmployeeId] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('lastEmployeeId') || '';
    }
    return '';
  });
  const [discount, setDiscount] = useState(0);
  const [notes, setNotes] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  // Spec 008: escaneo, devoluciones/anulación y movimientos de caja.
  const [showScanner, setShowScanner] = useState(false);
  const scannerVideoRef = useRef<HTMLVideoElement>(null);
  const scannerControlsRef = useRef<any>(null);
  const scanBufferRef = useRef('');
  const scanTimerRef = useRef<any>(null);
  const [voidTarget, setVoidTarget] = useState<any>(null);
  const [voidReason, setVoidReason] = useState('');
  const [returnTarget, setReturnTarget] = useState<any>(null);
  const [returnReason, setReturnReason] = useState('');
  const [returnItems, setReturnItems] = useState<{ sale_item_id: string; name: string; max: number; quantity: number; restock: boolean }[]>([]);
  const [openingCash, setOpeningCash] = useState(0);
  const [cashWithdrawals, setCashWithdrawals] = useState(0);
  const [cashDeposits, setCashDeposits] = useState(0);
  const [cashTips, setCashTips] = useState(0);
  const [sessionRole, setSessionRole] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState('');

  // Rol real de la sesión del dispositivo (para resolver la lista de precios).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await localDb.getMySession();
        if (alive) setSessionRole(res?.data?.session?.role || null);
      } catch { /* sin sesión: se usa el rol verificado */ }
    })();
    return () => { alive = false; };
  }, []);
  const [dbCash, setDbCash] = useState({ opening: 0, withdrawals: 0, deposits: 0, tips: 0 });
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashForm, setCashForm] = useState<{ type: 'RETIRO' | 'INGRESO' | 'PROPINA'; amount: number; note: string }>({
    type: 'RETIRO',
    amount: 0,
    note: '',
  });
  const [showClosingModal, setShowClosingModal] = useState(false);
  const [showTicket, setShowTicket] = useState(false);
  const [ticketData, setTicketData] = useState<any>(null);
  const [isAccountHouse, setIsAccountHouse] = useState(false);
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [selectedPendingAccount, setSelectedPendingAccount] = useState<string>('');
  const [showNewPendingModal, setShowNewPendingModal] = useState(false);
  const [newPendingName, setNewPendingName] = useState('');
  const [showSaleDetails, setShowSaleDetails] = useState(false);

  const [salePaymentMethod, setSalePaymentMethod] = useState({
    efectivo: 0,
    transferencia: 0,
    usd: 0,
    eur: 0,
  });
  const [chargeInUsd, setChargeInUsd] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentWarning, setPaymentWarning] = useState<string | null>(null);
  const [expandedAccounts, setExpandedAccounts] = useState<Set<string>>(new Set());
  const [pendingSectionCollapsed, setPendingSectionCollapsed] = useState(false);
  const [editingItemAccountId, setEditingItemAccountId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [showEditItemModal, setShowEditItemModal] = useState(false);
  const [editItemQuantity, setEditItemQuantity] = useState<number>(1);

  // Doble turno (opcional): cargar configuración del servidor.
  useEffect(() => {
    (async () => {
      try {
        const res = await localDb.settings.get('');
        const all = res?.data || {};
        setDoubleShiftEnabled(!!all.double_shift_enabled);
        setShiftCutoffHour(typeof all.shift_cutoff_hour === 'number' ? all.shift_cutoff_hour : 15);
      } catch { /* usa los valores por defecto */ }
    })();
  }, []);

  // Tick de reloj: recalcula el turno actual cuando el tiempo cruza la hora de corte.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);
  const [rawInputValues, setRawInputValues] = useState<Record<string, string>>({});

  const toggleAccountExpansion = (accountId: string) => {
    setExpandedAccounts(prev => {
      const newSet = new Set(prev);
      if (newSet.has(accountId)) {
        newSet.delete(accountId);
      } else {
        newSet.add(accountId);
      }
      return newSet;
    });
  };

  const expandAllAccounts = () => {
    setExpandedAccounts(new Set(pendingAccounts.map(a => a.id)));
  };

  const collapseAllAccounts = () => {
    setExpandedAccounts(new Set());
  };

  const handleEditItem = (accountId: string, item: any) => {
    setEditingItemAccountId(accountId);
    setEditingItem(item);
    setEditItemQuantity(item.quantity);
    setShowEditItemModal(true);
  };

  const handleSaveEditItem = async () => {
    if (!editingItemAccountId || !editingItem) return;

    const account = pendingAccounts.find(a => a.id === editingItemAccountId);
    if (!account) return;

    const currentItems = account.items || [];
    const newItems = currentItems.map(i => {
      if (i.product_id === editingItem.product_id && i.added_at === editingItem.added_at) {
        return {
          ...i,
          quantity: editItemQuantity,
          subtotal: editItemQuantity * (i.unit_price)
        };
      }
      return i;
    });

    const result = await updatePendingAccountItems(editingItemAccountId, newItems);
    if (result.success) {
      toast.success('Cantidad actualizada');
    } else {
      toast.error(result.error || 'Error al actualizar');
    }
    setShowEditItemModal(false);
    setEditingItem(null);
    setEditingItemAccountId(null);
  };

  const handleDeleteItem = async (accountId: string, itemToDelete: any) => {
    const account = pendingAccounts.find(a => a.id === accountId);
    if (!account) return;

    const currentItems = account.items || [];
    const newItems = currentItems.filter(i => 
      !(i.product_id === itemToDelete.product_id && i.added_at === itemToDelete.added_at)
    );

    const result = await updatePendingAccountItems(accountId, newItems);
    if (result.success) {
      toast.success('Producto eliminado');
    } else {
      toast.error(result.error || 'Error al eliminar');
    }
  };

  useEffect(() => {
    getPendingAccounts();
  }, []);

  const handleEmployeeChange = (id: string) => {
    setEmployeeId(id);
    if (typeof window !== 'undefined') {
      localStorage.setItem('lastEmployeeId', id);
    }
  };

  const [closingNotes, setClosingNotes] = useState('');
  const [closingAmount, setClosingAmount] = useState(0);
  const [closingSales, setClosingSales] = useState<any[]>([]);
  const [closingLoading, setClosingLoading] = useState(false);
  const [isProcessingSale, setIsProcessingSale] = useState(false);
  const [isProcessingCharge, setIsProcessingCharge] = useState(false);
  const [isCreatingPending, setIsCreatingPending] = useState(false);
  const [showPreticket, setShowPreticket] = useState(false);
  const [preticketData, setPreticketData] = useState<any>(null);
  const [currencyBreakdown, setCurrencyBreakdown] = useState({
    cupEfectivo: 0,
    cupTransfer: 0,
    usd: 0,
    eur: 0,
  });
  const [showChargeMixModal, setShowChargeMixModal] = useState(false);
  const [selectedAccountForCharge, setSelectedAccountForCharge] = useState<any>(null);
  const [chargeBreakdown, setChargeBreakdown] = useState({
    efectivo: 0,
    transferencia: 0,
    usd: 0,
    eur: 0,
  });
  const [cancelJustification, setCancelJustification] = useState('');
  const [showCancelJustModal, setShowCancelJustModal] = useState(false);
  const [selectedAccountForCancel, setSelectedAccountForCancel] = useState<any>(null);
  const [showClosingWarning, setShowClosingWarning] = useState(false);
  const [closingWarningData, setClosingWarningData] = useState<{breakdown: number; expected: number} | null>(null);
  const [infoRecipe, setInfoRecipe] = useState<any>(null);
  const [pendingCancelAccount, setPendingCancelAccount] = useState<any>(null);

  // Función helper para operaciones seguras que siempre limpian el estado
  const safeExecute = async (
    operation: () => Promise<any>,
    setLoading: (val: boolean) => void,
    onSuccess?: () => void,
    successMessage?: string
  ) => {
    // La prevención de múltiples clics ya está en cada botón individual
    setLoading(true);
    try {
      const result = await operation();
      if (result?.success) {
        if (successMessage) toast.success(successMessage);
        onSuccess?.();
      } else {
        toast.error(result?.error || 'Error en la operación');
      }
    } catch (error: any) {
      if (import.meta.env.DEV) console.error('Error en operación:', error);
                    toast.error('Error de conexión. Intente de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  // Turno actual (reloj): cambia solo al cruzar la hora de corte (tick de 30 s).
  const currentShift: '1' | '2' = doubleShiftEnabled ? (now.getHours() < shiftCutoffHour ? '1' : '2') : '1';

  // Turno objetivo (Opción B): el más antiguo sin cerrar que tenga ventas en la fecha.
  // Automático: cubre el caso de un turno olvidado (ej. cerrar el Turno 1 después de las 15:00).
  const targetShift: '1' | '2' = (() => {
    if (!doubleShiftEnabled) return '1';
    for (const sh of ['1', '2'] as const) {
      const closed = isDateClosed(dailyClosings, closingDate, sh);
      const hasSales = sales.some(s => {
        const sd = new Date(s.date).toISOString().split('T')[0];
        return sd === closingDate && !s.is_account_house && (s.shift || '1') === sh;
      });
      if (!closed && hasSales) return sh;
    }
    return currentShift;
  })();

  const todaySales = sales.filter(s => {
    const saleDate = new Date(s.date).toISOString().split('T')[0];
    if (saleDate !== closingDate) return false;
    if (s.is_account_house) return false;
    if (s.voided_at) return false;
    if (doubleShiftEnabled && (s.shift || '1') !== targetShift) return false;
    return true;
  });

  const todayQuickSales = todaySales.filter(s => s.sale_type === 'VENTA_RAPIDA').length;
  const nextQuickSaleNumber = todayQuickSales + 1;

  const todayTotal = todaySales.reduce((sum, s) => sum + (Number(s.total_amount) || 0), 0);
  const todayDiscounts = todaySales.reduce((sum, s) => sum + (Number(s.discount) || 0), 0);
  const [todayRefunds, setTodayRefunds] = useState(0);

  // Para VENDER se evalúa el turno actual; para el cierre, el turno objetivo.
  const isSellingBlocked = doubleShiftEnabled
    ? isDateClosed(dailyClosings, closingDate, currentShift)
    : isDateClosed(dailyClosings, closingDate);
  const isTargetClosed = doubleShiftEnabled
    ? isDateClosed(dailyClosings, closingDate, targetShift)
    : isDateClosed(dailyClosings, closingDate);

  const handleExportSales = () => {
    const columns = [
      { header: 'Fecha', key: 'date' },
      { header: 'Tipo', key: 'sale_type' },
{ header: 'Subtotal', key: 'subtotal', format: (v: number) => v?.toFixed(2).replace('.', ',') || '0,00' },
            { header: 'Descuento', key: 'discount', format: (v: number) => v?.toFixed(2).replace('.', ',') || '0,00' },
            { header: 'Total', key: 'total_amount', format: (v: number) => v?.toFixed(2).replace('.', ',') || '0,00' },
      { header: 'Método', key: 'payment_method' },
      { header: 'Empleado', key: 'employee_name' },
    ];
    
    const data = sales.map(s => ({
      ...s,
      date: new Date(s.date).toLocaleString('es-ES'),
      subtotal: Number(s.subtotal) || 0,
      total_amount: Number(s.total_amount) || 0,
      discount: Number(s.discount) || 0,
    }));
    
    exportToExcel(columns, data, `ventas_${new Date().toISOString().split('T')[0]}`);
  };

  const handleExportSalesPdf = () => {
    const rows = todaySales.map(s => [
      new Date(s.date).toLocaleString('es-ES'),
      s.sale_type,
      (Number(s.total_amount) || 0).toFixed(2),
      (Number(s.discount) || 0).toFixed(2),
      s.payment_method || '',
    ]);
    exportReportPdf(
      'Ventas del día',
      ['Fecha', 'Tipo', 'Total', 'Descuento', 'Método de pago'],
      rows,
      closingDate
    );
  };

  const openReturnModal = (sale: any) => {
    setReturnTarget(sale);
    setReturnReason('');
    setReturnItems((sale.items || []).map((it: any) => ({
      sale_item_id: it.id,
      name: it.product_name || products.find(p => p.id === it.product_id)?.name || 'Producto',
      max: Number(it.quantity) || 0,
      quantity: Number(it.quantity) || 0,
      restock: true,
    })));
  };

  const confirmReturn = async () => {
    if (!returnTarget) return;
    const items = returnItems
      .filter(i => i.quantity > 0)
      .map(i => ({ sale_item_id: i.sale_item_id, quantity: i.quantity, restock: i.restock }));
    if (items.length === 0) {
      toast.error('Seleccione al menos un ítem a devolver');
      return;
    }
    const res = await returnSale(returnTarget.id, items, returnReason);
    if (!res.success) {
      toast.error(res.error || 'No se pudo registrar la devolución');
      return;
    }
    toast.success(`Devolución registrada ($${(res.total || 0).toFixed(2)})`);
    setReturnTarget(null);
    setShowClosingModal(false);
  };

  const confirmVoid = async () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      toast.error('El motivo de anulación es obligatorio');
      return;
    }
    const res = await voidSale(voidTarget.id, voidReason.trim());
    if (!res.success) {
      toast.error(res.error || 'No se pudo anular la venta');
      return;
    }
    toast.success('Venta anulada y stock repuesto');
    setVoidTarget(null);
    setShowClosingModal(false);
  };

  const openClosingModal = () => {
    const items = todaySales.map(s => ({
      id: s.id,
      total: Number(s.total_amount) || 0,
      discount: Number(s.discount) || 0,
      saleType: s.sale_type,
      date: s.created_at,
      items: (s as any).items || []
    }));
    
    // Calcular desglose de monedas desde las ventas del día
    let cupEfectivo = 0;
    let cupTransfer = 0;
    let usd = 0;
    let eur = 0;
    
    todaySales.forEach(sale => {
      // Usar campos numéricos si existen, sino usar fallback con parsing
      if (sale.efectivo !== undefined && sale.efectivo !== null) {
        cupEfectivo += Number(sale.efectivo) || 0;
      } else {
        // Fallback: parsear desde payment_method (ventas históricas)
        const parsed = parsePaymentMethodLegacy(sale.payment_method);
        cupEfectivo += parsed.efectivo;
      }
      
      if (sale.transferencia !== undefined && sale.transferencia !== null) {
        cupTransfer += Number(sale.transferencia) || 0;
      } else {
        const parsed = parsePaymentMethodLegacy(sale.payment_method);
        cupTransfer += parsed.transferencia;
      }
      
      if (sale.usd !== undefined && sale.usd !== null) {
        usd += Number(sale.usd) || 0;
      } else {
        const parsed = parsePaymentMethodLegacy(sale.payment_method);
        usd += parsed.usd;
      }
      
      if (sale.eur !== undefined && sale.eur !== null) {
        eur += Number(sale.eur) || 0;
      } else {
        const parsed = parsePaymentMethodLegacy(sale.payment_method);
        eur += parsed.eur;
      }
    });
    
    setCurrencyBreakdown({
      cupEfectivo,
      cupTransfer,
      usd,
      eur
    });
    
    setClosingSales(items);
    setClosingAmount(todayTotal - todayDiscounts - todayRefunds + openingCash - cashWithdrawals + cashDeposits);
    setClosingNotes('');
    setShowClosingModal(true);
  };

  // Recalcular el efectivo esperado al cambiar fondo/retiros/ingresos/devoluciones.
  useEffect(() => {
    setClosingAmount(
      todayTotal - todayDiscounts - todayRefunds
      + openingCash - cashWithdrawals + cashDeposits
      + dbCash.opening - dbCash.withdrawals + dbCash.deposits
    );
  }, [todayTotal, todayDiscounts, todayRefunds, openingCash, cashWithdrawals, cashDeposits, dbCash]);

  // Cargar devoluciones y movimientos de caja ya registrados en el turno.
  useEffect(() => {
    if (!showClosingModal) return;
    let cancelled = false;
    (async () => {
      const [returnsRes, cashRes] = await Promise.all([
        localDb.from('sale_returns').select('*').eq('user_id', user?.id || 'owner'),
        localDb.from('cash_movements').select('*').eq('user_id', user?.id || 'owner'),
      ]);
      if (cancelled) return;
      const sumReturns = (returnsRes.data || [])
        .filter((r: any) => String(r.date).slice(0, 10) === closingDate)
        .reduce((acc: number, r: any) => acc + Number(r.total || 0), 0);
      setTodayRefunds(sumReturns);

      const cashRows = (cashRes.data || []).filter((r: any) =>
        String(r.date).slice(0, 10) === closingDate &&
        (!doubleShiftEnabled || String(r.shift || '1') === targetShift)
      );
      const sumType = (type: string) => cashRows
        .filter((r: any) => r.type === type)
        .reduce((acc: number, r: any) => acc + Number(r.amount || 0), 0);
      setDbCash({
        opening: sumType('APERTURA'),
        withdrawals: sumType('RETIRO'),
        deposits: sumType('INGRESO'),
        tips: sumType('PROPINA'),
      });
    })();
    return () => { cancelled = true; };
  }, [showClosingModal, closingDate, targetShift, doubleShiftEnabled, user?.id]);

  const saveCashMovement = async () => {
    if (isSellingBlocked || isTargetClosed) {
      toast.error('El turno ya está cerrado; no se pueden registrar movimientos de caja');
      setShowCashModal(false);
      return;
    }
    if (!(cashForm.amount > 0)) {
      toast.error('Indique un monto mayor que 0');
      return;
    }
    const res = await addCashMovement({
      date: new Date().toISOString(),
      type: cashForm.type,
      amount: cashForm.amount,
      note: cashForm.note || null,
      shift: currentShift,
      register_id: null,
    });
    if (!res.success) {
      toast.error(res.error || 'No se pudo registrar el movimiento');
      return;
    }
    toast.success('Movimiento de caja registrado');
    setShowCashModal(false);
    setCashForm({ type: 'RETIRO', amount: 0, note: '' });
  };
  
  // Función helper para parsear payment_method legacy (ventas históricas)
  const parsePaymentMethodLegacy = (paymentMethod: string | null | undefined) => {
    const result = { efectivo: 0, transferencia: 0, usd: 0, eur: 0 };
    if (!paymentMethod) return result;
    
    // Parsear efectivo
    const efectivoMatch = paymentMethod.match(/Efectivo:\s*([\d.]+)/);
    if (efectivoMatch) result.efectivo = parseFloat(efectivoMatch[1]) || 0;
    
    // Parsear transferencia
    const transferMatch = paymentMethod.match(/Transfer:\s*([\d.]+)/);
    if (transferMatch) result.transferencia = parseFloat(transferMatch[1]) || 0;
    
    // Parsear USD
    const usdMatch = paymentMethod.match(/USD:\s*([\d.]+)/);
    if (usdMatch) result.usd = parseFloat(usdMatch[1]) || 0;
    
    // Parsear EUR
    const eurMatch = paymentMethod.match(/EUR:\s*([\d.]+)/);
    if (eurMatch) result.eur = parseFloat(eurMatch[1]) || 0;
    
    return result;
  };

  const confirmClosing = async (skipValidation = false) => {
    if (!user) return { success: false, error: 'No autenticado' };
    
    if (todaySales.length === 0) {
      toast.error('No hay ventas en la fecha seleccionada');
      return { success: false, error: 'No hay ventas en la fecha seleccionada' };
    }

    // Validar que el desglose cuadre con el total (solo si no se saltó la validación)
    if (!skipValidation) {
      const usdConverted = user?.usdEnabled ? currencyBreakdown.usd * (user?.usdRate || 0) : 0;
      const eurConverted = user?.eurEnabled ? currencyBreakdown.eur * (user?.eurRate || 0) : 0;
      const totalBreakdown = currencyBreakdown.cupEfectivo + currencyBreakdown.cupTransfer + usdConverted + eurConverted;
      const expectedTotal = todayTotal - todayDiscounts - todayRefunds + openingCash - cashWithdrawals + cashDeposits + dbCash.opening - dbCash.withdrawals + dbCash.deposits;
      
      if (Math.abs(totalBreakdown - expectedTotal) > 1) {
        setClosingWarningData({
          breakdown: totalBreakdown,
          expected: expectedTotal
        });
        setShowClosingWarning(true);
        return { success: false, error: 'El desglose no cuadra con el total' };
      }
    }
    
    setClosingLoading(true);
    try {
      const selectedEmployee = employees.find(e => e.id === employeeId);
      const result = await createDailyClosing({
        user_id: user.id,
        closing_date: closingDate,
        shift: targetShift,
        total_sales: todayTotal,
        total_discounts: todayDiscounts,
        total_refunds: todayRefunds,
        closing_amount: closingAmount,
        notes: closingNotes,
        created_by: employeeId || user.id,
        created_by_name: selectedEmployee ? selectedEmployee.name : user.name,
        cup_efectivo: currencyBreakdown.cupEfectivo,
        cup_transfer: currencyBreakdown.cupTransfer,
        usd: currencyBreakdown.usd,
        eur: currencyBreakdown.eur,
        sales_count: todaySales.length,
        opening_cash: dbCash.opening + openingCash,
        withdrawals: dbCash.withdrawals + cashWithdrawals,
        tips: dbCash.tips + cashTips,
      });
      if (result.success) {
        const cashMovements = [
          openingCash > 0 ? { type: 'APERTURA' as const, amount: openingCash, note: 'Fondo inicial del turno' } : null,
          cashWithdrawals > 0 ? { type: 'RETIRO' as const, amount: cashWithdrawals, note: 'Retiro de caja' } : null,
          cashDeposits > 0 ? { type: 'INGRESO' as const, amount: cashDeposits, note: 'Ingreso de caja' } : null,
          cashTips > 0 ? { type: 'PROPINA' as const, amount: cashTips, note: 'Propinas del turno' } : null,
        ].filter(Boolean) as { type: 'APERTURA' | 'RETIRO' | 'INGRESO' | 'PROPINA'; amount: number; note: string }[];
        for (const movement of cashMovements) {
          await addCashMovement({
            date: new Date().toISOString(),
            type: movement.type,
            amount: movement.amount,
            note: movement.note,
            shift: targetShift,
            register_id: null,
          });
        }
        setOpeningCash(0);
        setCashWithdrawals(0);
        setCashDeposits(0);
        setCashTips(0);
        await logAction('closings', 'CREAR', {
          closing_date: closingDate,
          total_sales: todayTotal,
          total_discounts: todayDiscounts,
          total_refunds: todayRefunds,
          closing_amount: closingAmount,
          opening_cash: dbCash.opening + openingCash,
          withdrawals: dbCash.withdrawals + cashWithdrawals,
          tips: dbCash.tips + cashTips,
          created_by_name: selectedEmployee ? selectedEmployee.name : user.name,
        });
        toast.success(doubleShiftEnabled ? `Cierre de ${closingDate} · Turno ${targetShift} registrado` : `Cierre de caja del ${closingDate} registrado`);
        setShowClosingModal(false);
        getDailyClosings().catch(() => {});
        return { success: true };
      } else {
        toast.error(result.error || 'Error al registrar cierre');
        return { success: false, error: result.error || 'Error al registrar cierre' };
      }
    } catch (err) {
      toast.error((err as Error).message);
      return { success: false, error: (err as Error).message };
    } finally {
      setClosingLoading(false);
    }
  };
  
  const [cart, setCart] = useState<{
    product_id: string;
    name: string;
    quantity: number;
    price: number;
    cost: number;
    discount?: number;
    discount_reason?: string;
    unit: string;
    displayUnit?: string;
    is_recipe?: boolean;
    recipe_snapshot?: {
      name: string;
      ingredients: {
        product_id: string;
        quantity: number;
        cost: number;
      }[];
    };
  }[]>([]);

  // Combine products and recipes for the catalog
  const activePriceList = resolvePriceListForRole(sessionRole || verifiedRole || user?.role || 'owner');
  const priceByProduct = new Map<string, number>();
  if (activePriceList) {
    for (const pp of productPrices) {
      if (pp.price_list_id === activePriceList.id) priceByProduct.set(pp.product_id, Number(pp.price) || 0);
    }
  }

  const catalogItems = [
    ...activeProducts.filter(p => p.is_individual).map(p => ({
      ...p,
      is_recipe: false,
      price: priceByProduct.get(p.id) ?? (Number(p.price) || 0),
    })),
    ...recipes.map(r => {
      // Calculate cost of recipe
      const cost = r.ingredients.reduce((sum, ing) => {
        const product = products.find(p => p.id === ing.product_id);
        return sum + ((product?.cost || 0) * ing.quantity);
      }, 0);

      // Calculate available portions based on transit ingredients
      const transitMap = new Map<string, number>();
      for (const t of transitItems) {
        transitMap.set(t.product_id, (transitMap.get(t.product_id) || 0) + t.remaining);
      }

      const portionsPerIngredient = r.ingredients.map(ing => {
        const available = transitMap.get(ing.product_id) || 0;
        const product = products.find(p => p.id === ing.product_id);
        return {
          productId: ing.product_id,
          productName: product?.name || 'Producto Eliminado',
          needed: ing.quantity,
          unit: ing.unit || product?.unit || '',
          available,
          maxPortions: Math.floor(available / ing.quantity),
        };
      });

      const availablePortions = Math.min(...portionsPerIngredient.map(p => p.maxPortions));
      const missingIngredients = portionsPerIngredient.filter(p => p.maxPortions === 0);

      return {
        id: r.id,
        name: r.name,
        category: 'Recetas',
        price: r.selling_price,
        cost,
        unit: 'porción',
        quantity: 999, // Recipes don't have direct stock, it depends on ingredients
        availablePortions,
        missingIngredients: missingIngredients.length > 0 ? missingIngredients : undefined,
        is_recipe: true,
        recipe_snapshot: {
          name: r.name,
          ingredients: r.ingredients.map(ing => {
            const product = products.find(p => p.id === ing.product_id);
            return {
              product_id: ing.product_id,
              quantity: ing.quantity,
              cost: product?.cost || 0
            };
          })
        }
      };
    })
  ];

  const filteredProducts = catalogItems.filter(item =>
    item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (item.category && item.category.toLowerCase().includes(searchTerm.toLowerCase())) ||
    String((item as any).sku || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    String((item as any).barcode || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const addToCart = (item: any) => {
    setCart(current => {
      const existing = current.find(c => c.product_id === item.id);
      const step = getUnitStep(item.unit, item.is_recipe);
      if (existing) {
        return current.map(c => 
          c.product_id === item.id 
            ? { ...c, quantity: c.quantity + step }
            : c
        );
      }
      setRawInputValues(prev => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      return [...current, {
        product_id: item.id,
        name: item.name,
        quantity: step,
        price: item.price,
        cost: item.cost,
        unit: item.unit,
        displayUnit: normalizeUnit(item.unit) || item.unit,
        is_recipe: item.is_recipe,
        price_usd: Number(item.price_usd) || 0,
        recipe_snapshot: item.recipe_snapshot
      }];
    });
  };

  const handleScanCode = (raw: string) => {
    const code = raw.trim().toLowerCase();
    if (!code) return;
    const item = catalogItems.find((p: any) =>
      String(p.barcode || '').toLowerCase() === code || String(p.sku || '').toLowerCase() === code
    );
    if (!item) {
      toast.error(`Código no encontrado: ${raw}`);
      return;
    }
    addToCart(item);
    toast.success(`Agregado: ${item.name}`);
  };

  // Lector USB/Bluetooth en modo teclado: acumula pulsaciones rápidas y busca al Enter.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.key === 'Enter') {
        const code = scanBufferRef.current.trim();
        scanBufferRef.current = '';
        if (code.length >= 3) {
          e.preventDefault();
          handleScanCode(code);
        }
        return;
      }
      if (e.key.length === 1) {
        scanBufferRef.current += e.key;
        clearTimeout(scanTimerRef.current);
        scanTimerRef.current = setTimeout(() => { scanBufferRef.current = ''; }, 150);
      }
    };
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
      clearTimeout(scanTimerRef.current);
    };
  }, [catalogItems]);

  useEffect(() => {
    if (!showScanner) return;
    let cancelled = false;
    const reader = new BrowserMultiFormatReader();
    (async () => {
      try {
        const controls = await reader.decodeFromVideoDevice(undefined, scannerVideoRef.current!, (result) => {
          if (result && !cancelled) {
            try { controls.stop(); } catch { /* ignore */ }
            setShowScanner(false);
            handleScanCode(result.getText());
          }
        });
        scannerControlsRef.current = controls;
      } catch {
        toast.error('No se pudo abrir la cámara. En tablets por LAN se requiere HTTPS; use un lector USB.');
        setShowScanner(false);
      }
    })();
    return () => {
      cancelled = true;
      try { scannerControlsRef.current?.stop(); } catch { /* ignore */ }
      scannerControlsRef.current = null;
    };
  }, [showScanner]);

  const openOrderForSelectedTable = selectedTableId
    ? kitchenOrders.find(o => o.table_id === selectedTableId && o.status !== 'delivered' && o.status !== 'cancelled') || null
    : null;

  const handleSendToKitchen = async () => {
    if (!selectedTableId || cart.length === 0) {
      toast.error('Seleccione una mesa y agregue productos');
      return;
    }
    // Si ya hay una comanda abierta, enviar solo lo nuevo (evita duplicar).
    const alreadySent = new Map<string, number>();
    if (openOrderForSelectedTable) {
      for (const i of kitchenOrderItems.filter(i => i.order_id === openOrderForSelectedTable.id)) {
        alreadySent.set(i.product_id, (alreadySent.get(i.product_id) || 0) + (Number(i.quantity) || 0));
      }
    }
    const newItems = cart
      .map(item => ({
        product_id: item.product_id,
        name: item.name,
        quantity: item.quantity - (alreadySent.get(item.product_id) || 0),
        notes: item.discount_reason || null,
        unit_price: item.price,
        is_recipe: item.is_recipe,
        recipe_snapshot: item.recipe_snapshot,
      }))
      .filter(item => item.quantity > 0);
    if (newItems.length === 0) {
      toast.error('No hay productos nuevos para enviar a cocina');
      return;
    }
    const res = await sendKitchenOrder(selectedTableId, newItems, notes);
    if (!res.success) {
      toast.error(res.error || 'No se pudo enviar la comanda');
      return;
    }
    toast.success('Comanda enviada a cocina');
    setCart([]);
    setDiscount(0);
    setNotes('');
  };

  const handleLoadComanda = () => {
    if (!openOrderForSelectedTable) {
      toast.error('La mesa no tiene una comanda abierta');
      return;
    }
    const items = kitchenOrderItems
      .filter(i => i.order_id === openOrderForSelectedTable.id)
      .map(i => {
        const product = products.find(p => p.id === i.product_id);
        const unit = product?.unit || 'u';
        return {
          product_id: i.product_id,
          name: i.name,
          quantity: Number(i.quantity) || 1,
          price: Number(i.unit_price) || 0,
          cost: Number(product?.cost) || 0,
          unit,
          displayUnit: normalizeUnit(unit),
          is_recipe: !!(i.is_recipe === 1 || i.is_recipe === true),
          recipe_snapshot: i.recipe_snapshot,
        };
      });
    setCart(items);
    toast.success('Comanda cargada');
  };
  const updateQuantity = (product_id: string, delta: number) => {
    setCart(current => current.map(item => {
      if (item.product_id === product_id) {
        const unitStep = getUnitStep(item.unit, item.is_recipe);
        const minQty = getUnitMin(item.unit, item.is_recipe);
        const effectiveDelta = Math.abs(delta) === 1 ? Math.sign(delta) * unitStep : delta;
        const newQty = Math.max(minQty, item.quantity + effectiveDelta);
        return { ...item, quantity: newQty };
      }
      return item;
    }));
  };

  const removeFromCart = (product_id: string) => {
    setCart(current => current.filter(item => item.product_id !== product_id));    setRawInputValues(prev => {
      const next = { ...prev };
      delete next[product_id];
      return next;
    });
  };

  const getMaxQuantity = (item: typeof cart[0]): number => {
    if (item.is_recipe) return 9999;
    const product = products.find(p => p.id === item.product_id);
    if (!product) return 1;
    const inTransit = Number(product.in_transit || 0);
    const quantity = Number(product.quantity || 0);
    return Math.max(0.0001, inTransit > 0 ? inTransit : quantity);
  };

  const handleQuantityChange = (product_id: string, value: string) => {
    setRawInputValues(prev => ({ ...prev, [product_id]: value }));
  };

  const handleQuantityBlur = (product_id: string, value: string) => {
    setRawInputValues(prev => {
      const next = { ...prev };
      delete next[product_id];
      return next;
    });
    const item = cart.find(c => c.product_id === product_id);
    if (!item) return;
    const step = getUnitStep(item.unit, item.is_recipe);
    const numRaw = parseFloat(value.replace(',', '.'));
    const num = item.displayUnit && normalizeUnit(item.displayUnit) !== normalizeUnit(item.unit)
      ? convertUnit(numRaw, normalizeUnit(item.displayUnit), normalizeUnit(item.unit))
      : numRaw;
    if (value === '' || isNaN(numRaw) || numRaw <= 0) {
      setCart(current => current.map(c =>
        c.product_id === product_id ? { ...c, quantity: step } : c
      ));
      return;
    }
    const clamped = item.is_recipe ? Math.round(num) : num;
    const maxQty = getMaxQuantity(item);
    const finalQty = clamped > maxQty ? maxQty : clamped;
    if (clamped !== num || finalQty !== num || numRaw !== num) {
      if (clamped !== num && item.is_recipe) toast.warning('Las recetas se venden en unidades enteras');
      else if (finalQty !== num) toast.warning(`Stock máximo disponible: ${maxQty}`);
      setCart(current => current.map(c =>
        c.product_id === product_id ? { ...c, quantity: Math.max(step, finalQty) } : c
      ));
      return;
    }
    setCart(current => current.map(c =>
      c.product_id === product_id ? { ...c, quantity: finalQty } : c
    ));
  };

  const itemNet = (item: { price: number; quantity: number; discount?: number }) =>
    Math.max(0, item.price * item.quantity - (Number(item.discount) || 0));
  const subtotal = cart.reduce((sum, item) => sum + itemNet(item), 0);
  const total = Math.max(0, subtotal - Math.min(discount, subtotal));

  // Cobro en USD: usa price_usd del producto si existe; si no, convierte el neto CUP por la tasa.
  const usdRate = Number(user?.usdRate) || 0;
  const usdSubtotal = cart.reduce((sum, item) => {
    const qty = Number(item.quantity) || 0;
    const priceUsd = Number((item as any).price_usd) || 0;
    const netCup = itemNet(item);
    if (priceUsd > 0) return sum + Math.max(0, priceUsd * qty - (usdRate > 0 ? (Number(item.discount) || 0) / usdRate : 0));
    return sum + (usdRate > 0 ? netCup / usdRate : 0);
  }, 0);
  const usdTotal = Math.max(0, Math.round((usdSubtotal - (usdRate > 0 ? discount / usdRate : 0)) * 100) / 100);
  const saleTotalCup = chargeInUsd && usdRate > 0 ? Math.round(usdTotal * usdRate * 1e6) / 1e6 : total;

  useEffect(() => {
    if (!showPreview) setChargeInUsd(false);
  }, [showPreview]);

  const handleCheckout = () => {
    if (!user) return;
    if (cart.length === 0) {
      toast.error('El carrito está vacío');
      return;
    }
    
    if (deliveryFee > 0) {
      const deliveryValidation = validateNumber(String(deliveryFee), { min: 0, fieldName: 'Costo de delivery' });
      if (!deliveryValidation.isValid) {
        toast.error(deliveryValidation.error);
        return;
      }
    }
    
    if (discount > 0) {
      const discountValidation = validateNumber(String(discount), { min: 0, max: subtotal, fieldName: 'Descuento' });
      if (!discountValidation.isValid) {
        toast.error(discountValidation.error);
        return;
      }
    }
    
    setIsProcessingSale(false);
    setShowPreview(true);
  };

  const confirmSale = async () => {
    if (!user) return;
    if (isProcessingSale) return;
    setIsProcessingSale(true);

    // Validar método de pago si no es cuenta casa
    if (!isAccountHouse && chargeInUsd) {
      if (usdRate <= 0) {
        setPaymentError('Configure la tasa de cambio USD en Ajustes para cobrar en USD');
        setIsProcessingSale(false);
        return;
      }
      const paidUsd = Number(salePaymentMethod.usd) || 0;
      if (paidUsd + 1e-9 < usdTotal) {
        const missing = Math.round((usdTotal - paidUsd) * 100) / 100;
        setPaymentError(paidUsd === 0
          ? 'Debe especificar el pago en USD para procesar la venta'
          : `Falta por pagar: ${formatNumber(missing, 2)} USD`);
        setPaymentWarning(null);
        setIsProcessingSale(false);
        return;
      }
      setPaymentWarning(paidUsd > usdTotal
        ? `Sobrepago: ${formatNumber(Math.round((paidUsd - usdTotal) * 100) / 100, 2)} USD de vuelto`
        : null);
    } else if (!isAccountHouse) {
      const roundedTotal = Math.round(total * 1e6) / 1e6;
      const usdConverted = user?.usdEnabled ? salePaymentMethod.usd * (user?.usdRate || 0) : 0;
      const eurConverted = user?.eurEnabled ? salePaymentMethod.eur * (user?.eurRate || 0) : 0;
      const totalPaid = Math.round((salePaymentMethod.efectivo + (user?.cupTransferEnabled ? salePaymentMethod.transferencia : 0) + usdConverted + eurConverted) * 1e6) / 1e6;
      
      if (totalPaid < roundedTotal) {
        const missingAmount = Math.round((roundedTotal - totalPaid) * 1e6) / 1e6;
        if (totalPaid === 0) {
          setPaymentError('Debe especificar el desglose de pago para procesar la venta');
        } else {
          setPaymentError(`Falta por pagar: $${formatNumber(missingAmount, 6)} CUP`);
        }
        setPaymentWarning(null);
        setIsProcessingSale(false);
        return;
      }
      
      // Detectar sobrepago
      if (totalPaid > roundedTotal) {
        const overpaidAmount = Math.round((totalPaid - roundedTotal) * 1e6) / 1e6;
        setPaymentWarning(`Sobrepago: $${formatNumber(overpaidAmount, 6)} CUP de vuelto`);
      } else {
        setPaymentWarning(null);
      }
    } else {
      setPaymentWarning(null);
    }

    const saleNotes = saleType === 'VENTA_RAPIDA' 
      ? `Venta rápida ${nextQuickSaleNumber}${notes ? ' - ' + notes : ''}`
      : notes;

    // Construir método de pago convertido a CUP
    const usdConverted = user?.usdEnabled ? salePaymentMethod.usd * (user?.usdRate || 0) : 0;
    const eurConverted = user?.eurEnabled ? salePaymentMethod.eur * (user?.eurRate || 0) : 0;
    const paymentMethod = isAccountHouse
      ? 'Cuenta Casa'
      : chargeInUsd
        ? `USD: ${Number(salePaymentMethod.usd) || 0} (tasa ${usdRate})`
        : `Efectivo: ${salePaymentMethod.efectivo}${user?.cupTransferEnabled ? `, Transfer: ${salePaymentMethod.transferencia}` : ''}${usdConverted > 0 ? `, USD: ${usdConverted}` : ''}${eurConverted > 0 ? `, EUR: ${eurConverted}` : ''}`;

    const timeoutId = setTimeout(() => {
      setIsProcessingSale(false);
      setShowPreview(false);
      setPaymentError(null);
      setPaymentWarning(null);
      setSalePaymentMethod({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
      toast.error('Tiempo de espera agotado. Intente de nuevo.');
    }, 15000);

    try {
      const result = await addSale({
        employee_id: employeeId || user.id,
        items: cart.map(item => {
          const priceUsd = Number((item as any).price_usd) || 0;
          const sellingPrice = chargeInUsd && usdRate > 0
            ? (priceUsd > 0 ? Math.round(priceUsd * usdRate * 1e6) / 1e6 : item.price)
            : item.price;
          const itemSubtotal = chargeInUsd
            ? Math.round((sellingPrice * item.quantity - (Number(item.discount) || 0)) * 1e6) / 1e6
            : itemNet(item);
          return {
            product_id: item.product_id,
            quantity: item.quantity,
            unit_cost: item.cost,
            selling_price: sellingPrice,
            subtotal: itemSubtotal,
            discount: Number(item.discount) || 0,
            discount_reason: item.discount_reason || null,
            is_recipe: item.is_recipe,
            price_usd: priceUsd,
            recipe_snapshot: item.recipe_snapshot
          };
        }),
        total_amount: saleTotalCup,
        date: closingDate,
        sale_type: saleType,
        is_account_house: isAccountHouse,
        notes: saleNotes,
        discount,
        price_list_id: activePriceList?.id || null,
        price_list_name: activePriceList?.name || null,
        kitchen_order_id: openOrderForSelectedTable?.id || null,
        payment_method: paymentMethod,
        efectivo: isAccountHouse || chargeInUsd ? 0 : (Number(salePaymentMethod.efectivo) || 0),
        transferencia: isAccountHouse || chargeInUsd ? 0 : (user?.cupTransferEnabled ? (Number(salePaymentMethod.transferencia) || 0) : 0),
        usd: isAccountHouse ? 0 : (chargeInUsd || user?.usdEnabled ? (Number(salePaymentMethod.usd) || 0) : 0),
        eur: isAccountHouse || chargeInUsd ? 0 : (user?.eurEnabled ? (Number(salePaymentMethod.eur) || 0) : 0),
        usd_total: chargeInUsd ? usdTotal : null,
        exchange_rate: chargeInUsd ? usdRate : null,
      });

      if (!result.success) {
        setShowPreview(false);
        setPaymentError(null);
        setPaymentWarning(null);
        toast.error(result.error || 'No se pudo completar la venta');
        return;
      }

      // Capturar items del cart antes de limpiar
      const cartItems = cart.map(item => ({
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.price,
        subtotal: itemNet(item)
      }));

      // Limpiar estados de venta exitosa
      setCart([]);
      setDiscount(0);
      setSelectedTableId('');
      fetchKitchenData().catch(() => {});
      setNotes('');
      setShowPreview(false);
      setPaymentError(null);
      setPaymentWarning(null);
      setSalePaymentMethod({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
      
      toast.success('Venta registrada exitosamente');

      // Intentamos registrar la acción pero no bloqueamos laUI
      try {
        const selectedEmployee = employees.find(e => e.id === employeeId);
        await useDatabaseStore.getState().logAction('sales', 'VENTA', {
          total: total,
          items_count: cartItems.length,
          sale_type: saleType,
          sale_name: saleType === 'VENTA_RAPIDA' ? `Venta rápida ${nextQuickSaleNumber}` : null,
          employee: selectedEmployee?.name || user?.name || 'Dueño',
          is_account_house: isAccountHouse
        });
      } catch (logError) {
        if (import.meta.env.DEV) console.warn('Error logging action:', logError);
      }

      // Generar ticket si está habilitado
      if (user?.generateTicket) {
        const selectedEmployee = employees.find(e => e.id === employeeId);
        const empName = selectedEmployee ? selectedEmployee.name : (user.name || 'Dueño');
        const saleLabel = saleType === 'VENTA_RAPIDA' ? `Venta rápida ${nextQuickSaleNumber}` : (saleType === 'SALON' ? 'Salón' : saleType === 'DOMICILIO' ? 'Domicilio' : saleType === 'BAR' ? 'Bar' : 'Venta');
        
        setPreticketData({
          items: cartItems,
          total: isAccountHouse ? 0 : total,
          employeeName: empName,
          businessName: user.businessName || 'Mi Negocio',
          saleLabel: saleLabel,
          isPreticket: true,
          employeeRole: selectedEmployee ? selectedEmployee.role : (user.name ? 'Dueño' : ''),
          date: new Date(closingDate + 'T' + new Date().toTimeString().slice(0,8))
        });
        setShowPreticket(true);

        setTicketData({
          items: cartItems,
          total: isAccountHouse ? 0 : total,
          employeeName: empName,
          businessName: user.businessName || 'Mi Negocio',
          ticketMessage: user.ticketMessage || '¡Gracias por su visita!',
          saleType: saleType,
          isAccountHouse: isAccountHouse,
          deliveryFee: deliveryFee,
          employeeRole: selectedEmployee ? selectedEmployee.role : (user.name ? 'Dueño' : ''),
          date: new Date(closingDate + 'T' + new Date().toTimeString().slice(0,8))
        });
setShowTicket(true);
      }
    } catch (err) {
      setShowPreview(false);
      setPaymentError(null);
      setPaymentWarning(null);
      toast.error((err as Error).message || 'Error al registrar la venta');
    } finally {
      setIsProcessingSale(false);
      setShowPreview(false);
      setPaymentError(null);
      setPaymentWarning(null);
      setSalePaymentMethod({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
      clearTimeout(timeoutId);
    }
  };

  const selectedEmployee = employees.find(e => e.id === employeeId);
  const sellerName = selectedEmployee ? selectedEmployee.name : '(Yo)';

  return (
    <>
    <div className="flex h-[calc(100dvh-8rem)] min-w-0 flex-col gap-6 lg:flex-row">
      {/* Panel Izquierdo - Catálogo de Productos */}
      <div className="flex w-full min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm shadow-sm transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(255,193,7,0.15)]">
        <div className="border-b border-border/50 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="shrink-0 whitespace-nowrap text-lg font-semibold text-text">Punto de Venta</h2>
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={closingDate}
                onChange={e => setClosingDate(e.target.value)}
                className="w-auto h-8 text-sm font-mono"
              />
              {doubleShiftEnabled && (
                <span
                  className="text-xs px-2 py-1 rounded-full bg-primary/10 text-primary font-medium whitespace-nowrap"
                  title="El turno cambia solo según la hora de corte"
                >
                  Turno actual: {currentShift}
                </span>
              )}
              {isSellingBlocked && (
                <span className="text-xs px-2 py-1 rounded-full bg-success/20 text-success font-medium">Cerrado</span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activePriceList && (
              <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wide text-primary" title="Lista de precios asignada a tu rol">
                Lista: {activePriceList.name}
              </span>
            )}
            <div className="text-right">
              <p className="text-xs text-text-secondary">Ventas del día</p>
              <p className="font-mono font-bold text-primary">${todayTotal.toFixed(2)}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportSales}
              className="shrink-0 gap-2 whitespace-nowrap"
              title="Exportar ventas a Excel"
            >
              <Printer className="h-4 w-4" />
              Exportar
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportSalesPdf}
              className="shrink-0 gap-2 whitespace-nowrap"
              title="Exportar ventas a PDF"
            >
              <FileDown className="h-4 w-4" />
              PDF
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowCashModal(true)}
              disabled={isSellingBlocked || isTargetClosed}
              className="shrink-0 gap-2 whitespace-nowrap"
              title={isSellingBlocked || isTargetClosed ? 'El turno está cerrado' : 'Registrar retiro, ingreso o propina del turno'}
            >
              <Banknote className="h-4 w-4" />
              Caja
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={openClosingModal}
              disabled={todaySales.length === 0 || isTargetClosed}
              className="shrink-0 gap-2 whitespace-nowrap"
            >
              <DollarSign className="h-4 w-4" />
              {doubleShiftEnabled
                ? (todaySales.length === 0 ? 'Sin ventas' : isTargetClosed ? 'Día Cerrado' : `Cerrar Turno ${targetShift}`)
                : (isTargetClosed ? 'Día Cerrado' : todaySales.length === 0 ? 'Sin ventas' : 'Cierre de Caja')}
            </Button>
          </div>
        </div>
        <div className="relative flex items-center px-4 pt-3">
          <Search className="absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
          <Input
            placeholder="Buscar producto para vender..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 pr-24"
          />
          <div className="absolute right-5 top-1/2 flex -translate-y-1/2 gap-1">
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="rounded-lg border border-border bg-bg p-1.5 text-text-secondary hover:text-primary"
              title="Escanear con cámara"
            >
              <Camera className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const code = window.prompt('Código de barras o SKU:');
                if (code) handleScanCode(code);
              }}
              className="rounded-lg border border-border bg-bg p-1.5 text-text-secondary hover:text-primary"
              title="Buscar por código (lector USB)"
            >
              <ScanLine className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex-shrink-0 h-px bg-border/50 mx-4 mt-3" />
        
        {pendingAccounts && pendingAccounts.length > 0 && (
          <div className={`p-4 pb-2 ${pendingSectionCollapsed ? 'py-2' : ''}`}>
            {pendingSectionCollapsed ? (
              <div 
                className="flex items-center justify-between cursor-pointer hover:bg-warning/10 rounded p-2 -mx-2"
                onClick={() => setPendingSectionCollapsed(false)}
              >
                <h3 className="text-sm font-semibold text-warning flex items-center gap-2">
                  <Users className="h-4 w-4" />
                  Clientes Pendientes ({pendingAccounts.length})
                </h3>
                <span className="text-xs text-warning font-medium">▼ Expandir</span>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-warning flex items-center gap-2">
                    <Users className="h-4 w-4" />
                    Clientes Pendientes ({pendingAccounts.length})
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={expandAllAccounts}
                      className="text-xs px-2 py-1 bg-warning/20 text-warning hover:bg-warning/30 rounded font-medium"
                    >
                      Expandir Todos
                    </button>
                    <button
                      onClick={collapseAllAccounts}
                      className="text-xs px-2 py-1 bg-warning/20 text-warning hover:bg-warning/30 rounded font-medium"
                    >
                      Contraer Todos
                    </button>
                    <button
                      onClick={() => setPendingSectionCollapsed(true)}
                      className="text-xs px-2 py-1 bg-warning/20 text-warning hover:bg-warning/30 rounded font-medium"
                      title="Contraer sección"
                    >
                      ▲
                    </button>
                  </div>
                </div>
                <div className="space-y-2 max-h-96 overflow-y-auto">
              {pendingAccounts.map(account => {
                const accountItems = account.items || [];
                const isExpanded = expandedAccounts.has(account.id);
                return (
                  <div key={account.id} className={`p-3 rounded-lg border ${account.is_account_house ? 'bg-danger/10 border-danger/30' : 'bg-warning/5 border-warning/20'}`}>
                    <div 
                      className="flex items-center justify-between mb-2 cursor-pointer"
                      onClick={() => toggleAccountExpansion(account.id)}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-text-secondary">
                          {isExpanded ? '▼' : '▶'}
                        </span>
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium text-text text-sm">{account.client_name}</p>
                          <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                            account.sale_type === 'DOMICILIO' ? 'bg-blue-100 text-blue-700' : 
                            account.sale_type === 'BAR' ? 'bg-purple-100 text-purple-700' :
                            account.sale_type === 'VENTA_RAPIDA' ? 'bg-green-100 text-green-700' :
                            'bg-gray-100 text-gray-600'
                          }`}>
                            {account.sale_type === 'SALON' ? 'SALÓN' : 
                             account.sale_type === 'DOMICILIO' ? 'A DOMICILIO' : 
                             account.sale_type === 'BAR' ? 'BAR' : 
                             account.sale_type === 'VENTA_RAPIDA' ? 'VENTA RÁPIDA' : 'SALÓN'}
                          </span>
                          {account.is_account_house && (
                            <span className="text-xs px-1.5 py-0.5 bg-danger/20 text-danger rounded font-medium">CUENTA CASA</span>
                          )}
                        </div>
                        <p className="text-xs text-text-secondary">
                          {account.created_at_local ? new Date(account.created_at_local).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : new Date(new Date(account.created_at).getTime() + 3600000).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} - {accountItems.length} productos - ${(account.total_amount || 0).toFixed(2)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const result = await togglePendingAccountType(account.id);
                            if (result.success) {
                              toast.success(account.is_account_house ? 'Cambiado a venta normal' : 'Cambiado a Cuenta Casa');
                            } else {
                              toast.error(result.error || 'Error al cambiar tipo de cuenta');
                            }
                          }}
                          className={`text-xs px-2 py-1.5 rounded text-xs font-medium ${account.is_account_house ? 'bg-danger/10 text-danger border border-danger/30' : 'bg-warning/10 text-warning border border-warning/30'}`}
                          title={account.is_account_house ? 'Cambiar a venta normal' : 'Cambiar a Cuenta Casa'}
                        >
                          CC
                        </button>
                        <Button
                          size="default"
                          className="text-xs bg-success hover:bg-success/80"
                          onClick={() => {
                            setSelectedAccountForCharge(account);
                            setChargeBreakdown({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                            setShowChargeMixModal(true);
                          }}
                        >
                          Cobrar
                        </Button>
                        <Button
                          size="default"
                          variant="ghost"
                          className="text-xs text-danger hover:text-danger"
                          onClick={() => {
                            setSelectedAccountForCancel(account);
                            setCancelJustification('');
                            setShowCancelJustModal(true);
                          }}
                        >
                          X
                        </Button>
                        </div>
                    </div>
                    {isExpanded && accountItems.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-border/30 max-h-40 sm:max-h-56 overflow-y-auto">
                        <p className="text-xs font-medium text-text-secondary mb-1">Productos:</p>
                        <div className="space-y-1">
                          {accountItems.map((item, index) => (
                            <div key={`${item.product_id}-${index}`} className="flex items-center justify-between text-xs pl-2 group">
                              <span className="text-text">{item.product_name}</span>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleEditItem(account.id, item)}
                                  className="text-primary hover:text-primary/70 font-medium"
                                  title="Editar cantidad"
                                >
                                  x{item.quantity}
                                </button>
                                <span className="text-text-secondary">
                                  ${(item.unit_price * item.quantity).toFixed(2)}
                                </span>
                                <button
                                  onClick={() => handleDeleteItem(account.id, item)}
                                  className="text-danger hover:text-danger/70 opacity-0 group-hover:opacity-100 transition-opacity"
                                  title="Eliminar producto"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
              </>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
            {filteredProducts.map(product => (
              <button
                key={product.id}
                onClick={() => addToCart(product)}
                className="flex flex-col items-center justify-center rounded-xl border border-border/50 bg-bg/50 p-3 sm:p-4 text-center transition-all duration-300 hover:border-primary/50 hover:bg-primary/10 hover:shadow-[0_0_15px_-3px_rgba(205,164,52,0.2)] focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:ring-offset-surface"
              >
                {(product as any).photo_path ? (
                  <img
                    src={storageUrl((product as any).photo_path) || ''}
                    alt={product.name}
                    className="mb-2 h-16 w-16 rounded-lg border border-border object-cover"
                  />
                ) : (
                  <div className="mb-2 rounded-full bg-surface-hover p-3 text-text-secondary transition-colors group-hover:text-primary group-hover:bg-primary/20">
                    <ShoppingCart className="h-6 w-6" />
                  </div>
                )}
                <h3 className="font-medium text-text line-clamp-2 text-sm">{product.name}</h3>
                <p className="mt-1 font-mono text-sm font-bold text-primary drop-shadow-[0_0_8px_rgba(205,164,52,0.3)]">
                  ${product.price.toFixed(2)}
                </p>
                {Number((product as any).price_usd) > 0 && (
                  <p className="font-mono text-[10px] text-text-secondary">
                    ≈ ${Number((product as any).price_usd).toFixed(2)} USD
                  </p>
                )}
                <p className="mt-1 text-xs text-text-secondary">
                  {product.is_recipe ? (
                    <span className="flex items-center justify-center gap-1">
                      {((product as any).availablePortions > 0) ? (
                        `Rinde: ${(product as any).availablePortions} platos`
                      ) : (
                        <>
                          Agotado
                          <Info
                            size={14}
                            className="cursor-pointer text-amber-500 hover:text-amber-400 transition-colors"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInfoRecipe(product);
                            }}
                          />
                        </>
                      )}
                    </span>
                  ) : `En Tránsito: ${(product as { in_transit?: number }).in_transit || 0} ${product.unit}`}
                </p>
              </button>
            ))}
            {filteredProducts.length === 0 && (
              <div className="col-span-full py-12 text-center text-text-secondary">
                No se encontraron productos.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Panel Derecho - Carrito y Cobro */}
      <div className="flex w-full min-w-0 shrink-0 flex-col rounded-xl border border-border/50 bg-surface/80 backdrop-blur-sm shadow-sm lg:w-[440px] xl:w-[480px] transition-all duration-300 hover:border-primary/30 hover:shadow-[0_0_20px_-5px_rgba(205,164,52,0.15)]">
        <div className="border-b border-border/50 p-4">
          <h2 className="text-lg font-semibold text-text flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-primary drop-shadow-[0_0_8px_rgba(205,164,52,0.5)]" />
            Carrito Actual
          </h2>
        </div>

        <div className="flex-1 overflow-y-auto p-4 min-h-0 animate-scrollbar-pulse">
          {cart.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-text-secondary">
              <ShoppingCart className="mb-4 h-12 w-12 opacity-20" />
              <p>El carrito está vacío</p>
            </div>
          ) : (
            <div className="space-y-2">
              {cart.map(item => {
                const baseUnit = normalizeUnit(item.unit);
                const displayUnit = normalizeUnit(item.displayUnit || item.unit);
                const unitType = getUnitType(baseUnit);
                const compatibleUnits = unitType ? getCompatibleUnits(baseUnit).filter(u => u !== 'u' && u !== 'sac' && u !== 'lat') : [];
                const displayQuant = baseUnit !== displayUnit && getUnitType(displayUnit)
                  ? convertUnit(item.quantity, baseUnit, displayUnit)
                  : item.quantity;
                return (
                <div key={item.product_id} className="rounded-lg border border-border bg-bg p-2 sm:p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-medium text-text text-sm leading-tight flex-1 text-center" title={item.name}>{item.name}</h4>
                    <button 
                      onClick={() => removeFromCart(item.product_id)}
                      className="text-text-secondary hover:text-danger transition-colors p-1 shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-xs text-primary shrink-0">${item.price.toFixed(2)}</p>
                    
                    <div className="flex items-center gap-1">
                      <button 
                        onClick={() => {
                          setRawInputValues(prev => {
                            const next = { ...prev };
                            delete next[item.product_id];
                            return next;
                          });
                          updateQuantity(item.product_id, -1);
                        }}
                        className="rounded-md bg-surface-hover p-1.5 text-text hover:bg-border transition-colors"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={rawInputValues[item.product_id] ?? displayQuant}
                        onChange={(e) => handleQuantityChange(item.product_id, e.target.value)}
                        onBlur={(e) => handleQuantityBlur(item.product_id, e.target.value)}
                        className="w-14 text-center font-mono text-sm border border-border rounded px-1 py-0.5 bg-bg text-text focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                      <button 
                        onClick={() => {
                          setRawInputValues(prev => {
                            const next = { ...prev };
                            delete next[item.product_id];
                            return next;
                          });
                          updateQuantity(item.product_id, 1);
                        }}
                        className="rounded-md bg-surface-hover p-1.5 text-text hover:bg-border transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      
                      {compatibleUnits.length > 1 && (
                        <select
                          value={displayUnit}
                          onChange={(e) => {
                            const newUnit = normalizeUnit(e.target.value);
                            setRawInputValues(prev => {
                              const next = { ...prev };
                              delete next[item.product_id];
                              return next;
                            });
                            setCart(current => current.map(c =>
                              c.product_id === item.product_id ? { ...c, displayUnit: newUnit } : c
                            ));
                          }}
                          className="text-xs rounded border border-border bg-bg px-1 py-1 text-text-secondary hover:border-primary/50 focus:outline-none focus:border-primary"
                        >
                          {compatibleUnits.map(u => (
                            <option key={u} value={u}>{UNIT_LABELS[u]}</option>
                          ))}
                        </select>
                      )}
                    </div>
                    
                    <div className="text-right font-mono font-medium text-sm shrink-0">
                      ${itemNet(item).toFixed(2)}
                      {Number(item.discount) > 0 && (
                        <span className="block text-[10px] text-danger font-normal">
                          -${Number(item.discount).toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 border-t border-border/50 pt-1.5">
                    <span className="text-[10px] uppercase tracking-wide text-text-secondary">Desc.</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      aria-label={`Descuento ${item.name}`}
                      placeholder="0.00"
                      value={item.discount ?? ''}
                      onChange={(e) => {
                        const value = Math.max(0, Number(e.target.value) || 0);
                        setCart(current => current.map(c =>
                          c.product_id === item.product_id ? { ...c, discount: value } : c
                        ));
                      }}
                      className="w-20 rounded border border-border bg-bg px-1.5 py-0.5 text-center font-mono text-xs text-text focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    <input
                      type="text"
                      aria-label={`Motivo descuento ${item.name}`}
                      placeholder="Motivo del descuento (opcional)"
                      value={item.discount_reason || ''}
                      onChange={(e) => {
                        const value = e.target.value;
                        setCart(current => current.map(c =>
                          c.product_id === item.product_id ? { ...c, discount_reason: value } : c
                        ));
                      }}
                      className="flex-1 rounded border border-border bg-bg px-1.5 py-0.5 text-xs text-text focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
              );})}
            </div>
          )}
        </div>

        <div className="border-t border-border bg-bg/50">
          <button
            type="button"
            onClick={() => setShowSaleDetails(!showSaleDetails)}
            className={`w-full flex items-center justify-between px-4 py-3 transition-all duration-300 ${
              showSaleDetails 
                ? 'bg-bg/80' 
                : 'bg-gradient-to-r from-primary/5 via-primary/10 to-primary/5 animate-[glow_2s_ease-in-out_infinite] hover:from-primary/10 hover:via-primary/15 hover:to-primary/10'
            }`}
          >
            <span className="text-sm font-medium text-text-secondary">
              {showSaleDetails ? 'Detalles de Venta' : 'Total'}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-primary">${total.toFixed(2)}</span>
              <ChevronDown className={`h-4 w-4 text-primary transition-transform duration-300 ${showSaleDetails ? 'rotate-180' : ''}`} />
            </div>
          </button>

          {showSaleDetails && (
            <div className="max-h-[280px] overflow-y-auto p-4 space-y-4 animate-in slide-in-from-top-2 duration-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label htmlFor="saleType" className="text-xs font-medium text-text-secondary block mb-1">Tipo de Venta</label>
                <select 
                  id="saleType"
                  className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  value={saleType}
                  onChange={e => setSaleType(e.target.value as 'SALON' | 'DOMICILIO' | 'BAR' | 'VENTA_RAPIDA')}
                >
                  <option value="SALON">Salón</option>
                  <option value="DOMICILIO">Domicilio</option>
                  <option value="BAR">Bar</option>
                  <option value="VENTA_RAPIDA">Venta Rápida</option>
                </select>
              </div>
              {tables.length > 0 && (
                <div className="sm:col-span-2">
                  <label htmlFor="table_select" className="text-xs font-medium text-text-secondary block mb-1">Mesa (comandas a cocina)</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      id="table_select"
                      className="min-w-[160px] flex-1 rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                      value={selectedTableId}
                      onChange={(e) => setSelectedTableId(e.target.value)}
                    >
                      <option value="">Sin mesa</option>
                      {tables.map(table => {
                        const occupied = kitchenOrders.some(o =>
                          o.table_id === table.id && o.status !== 'delivered' && o.status !== 'cancelled'
                        );
                        return (
                          <option key={table.id} value={table.id}>
                            {table.name}{occupied ? ' (ocupada)' : ''}
                          </option>
                        );
                      })}
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSendToKitchen}
                      disabled={!selectedTableId || cart.length === 0}
                    >
                      Enviar a cocina
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleLoadComanda}
                      disabled={!selectedTableId || !openOrderForSelectedTable}
                    >
                      Cargar comanda
                    </Button>
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="seller" className="text-xs font-medium text-text-secondary block mb-1">Vendedor</label>
                <select
                  id="seller" 
                  className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  value={employeeId}
                  onChange={e => handleEmployeeChange(e.target.value)}
                >
                  <option value="">{user ? `Dueño: ${user.name}` : '(Yo)'}</option>
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.id}>{emp.role}: {emp.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {saleType === 'DOMICILIO' && (
              <div className="mt-3 p-3 rounded-lg bg-bg/50 border border-border/50">
                <label className="text-xs font-medium text-text-secondary block mb-1">
                  Costo Domicilio (para el motorista)
                </label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  className="w-full h-9 font-mono"
                  value={deliveryFee || ''}
                  onChange={e => setDeliveryFee(Number(e.target.value))}
                  placeholder="0.00"
                />
              </div>
            )}

            <div className="flex items-center gap-2 mt-3">
              <input
                type="checkbox"
                id="accountHouse"
                checked={isAccountHouse}
                disabled={selectedPendingAccount ? (pendingAccounts.find(a => a.id === selectedPendingAccount)?.items || []).length > 0 : false}
                onChange={e => setIsAccountHouse(e.target.checked)}
                className="w-4 h-4 rounded border-border text-primary focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <label htmlFor="accountHouse" className={`text-sm ${selectedPendingAccount ? ((pendingAccounts.find(a => a.id === selectedPendingAccount)?.items || []).length > 0 ? 'text-text-secondary' : 'text-text') : 'text-text'}`}>
                Cuenta Casa
                {selectedPendingAccount && (pendingAccounts.find(a => a.id === selectedPendingAccount)?.items || []).length > 0 && (
                  <span className="text-xs ml-1 text-warning">(usar botón CC)</span>
                )}
              </label>
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-text-secondary">Subtotal</span>
              <span className="font-mono">${subtotal.toFixed(2)}</span>
            </div>
            
            <div className="flex items-center justify-between text-sm">
              <span className="text-text-secondary">Descuento ($)</span>
              <Input 
                type="number" 
                min={0} 
                step="0.01" 
                className="w-24 h-8 text-right font-mono" 
                value={discount || ''} 
                onChange={e => setDiscount(Math.min(Number(e.target.value), subtotal))}
              />
            </div>

            <div className="flex items-center justify-between border-t border-border pt-3">
              <span className="text-lg font-bold text-text">Total</span>
              <span className="text-2xl font-mono font-bold text-primary">${total.toFixed(2)}</span>
            </div>
            </div>
          )}

          <div className="p-4">
            <Button 
              className="w-full h-12 text-base gap-2" 
              onClick={handleCheckout}
              disabled={cart.length === 0 || isSellingBlocked || isProcessingSale}
            >
              {isProcessingSale ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <CreditCard className="h-5 w-5" />
              )}
              {isProcessingSale ? 'Procesando...' : isSellingBlocked ? 'Día Cerrado' : 'Agregar Venta'}
            </Button>
          </div>
        </div>
      </div>

      {/* Checkout Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm modal-backdrop">
          <div className="w-full max-w-md max-h-[95vh] md:max-h-[85vh] overflow-y-auto overscroll-contain rounded-2xl border border-border/50 bg-surface p-3 md:p-6 shadow-2xl">
            <div className="mb-4 md:mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-text">Resumen de Venta</h2>
              <button
                onClick={() => {
                  setShowPreview(false);
                  setPaymentError(null);
                  setPaymentWarning(null);
                  setSalePaymentMethod({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                }}
                className="rounded-full p-2 text-text-secondary hover:bg-surface-hover hover:text-text transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 md:mb-6 space-y-2 md:space-y-3">
              {cart.map(item => (
                <div key={item.product_id} className="flex justify-between text-sm border-b border-border/50 pb-2">
                  <div className="flex gap-2 text-text">
                    <span className="font-mono text-primary">{item.quantity}x</span>
                    <span>{item.name}</span>
                  </div>
                  <span className="font-mono text-text-secondary">${itemNet(item).toFixed(2)}</span>
                </div>
              ))}
            </div>

            <div className="space-y-2 md:space-y-3 rounded-xl bg-bg/50 p-3 md:p-4 mb-4 md:mb-6">
              <div className="flex justify-between text-sm">
                <span className="text-text-secondary">Subtotal:</span>
                <span className="font-mono text-text">${subtotal.toFixed(2)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-sm text-danger">
                  <span>Descuento:</span>
                  <span className="font-mono">-${discount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm border-t border-border/50 pt-2">
                <span className="text-text-secondary">Costo Total:</span>
                <span className="font-mono text-text-secondary">
                  ${cart.reduce((sum, item) => sum + (item.cost * item.quantity), 0).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-success">Ganancia:</span>
                <span className="font-mono text-success">
                  {isAccountHouse ? '$0.00' : `$${(total - cart.reduce((sum, item) => sum + (item.cost * item.quantity), 0)).toFixed(2)}`}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-text-secondary">Margen de Ganancia:</span>
                <span className="font-mono text-text-secondary">
                  {isAccountHouse ? '0%' : (total > 0 ? (((total - cart.reduce((sum, item) => sum + (item.cost * item.quantity), 0)) / total) * 100).toFixed(1) : 0) + '%'}
                </span>
              </div>
              <div className="flex justify-between text-lg font-bold border-t border-border/50 pt-2">
                <span className="text-text">Total a Cobrar:</span>
                <span className="font-mono text-primary">
                  {isAccountHouse ? '$0.00' : `$${total.toFixed(2)}`}
                </span>
              </div>
            </div>

            {!isAccountHouse && (
            <div className="mb-3 md:mb-4 p-3 md:p-4 rounded-xl bg-bg/50 border border-border/30">
              <h4 className="text-sm font-semibold text-text mb-2 md:mb-3 flex items-center gap-2">
                Método de Pago <span className="text-danger">*</span>
              </h4>
              <p className="text-xs text-text-secondary mb-2 md:mb-3">Especifique el desglose del pago realizado por el cliente</p>
              {user?.usdEnabled && (
                <label className="flex items-center gap-2 mb-2 text-sm text-text cursor-pointer">
                  <input
                    id="charge_in_usd"
                    type="checkbox"
                    checked={chargeInUsd}
                    onChange={e => {
                      setChargeInUsd(e.target.checked);
                      setSalePaymentMethod({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                      setPaymentError(null);
                      setPaymentWarning(null);
                    }}
                  />
                  Cobrar en USD (precio USD del producto)
                </label>
              )}
              {chargeInUsd && (
                <p className="text-xs mb-2 text-text-secondary">
                  Total a cobrar: <span className="font-semibold text-text">${usdTotal.toFixed(2)} USD</span>
                  {' '}· equivale a ${formatNumber(saleTotalCup, 2)} CUP (1 USD = {usdRate} CUP)
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 md:gap-3">
                <div className={chargeInUsd ? 'hidden' : undefined}>
                  <label className="text-xs text-text-secondary block mb-1">Efectivo (CUP)</label>
                  <NumberInput
                    min={0}
                    max={calculateFieldMax('efectivo', salePaymentMethod, total, user?.usdRate || 0, user?.eurRate || 0, !!user?.cupTransferEnabled, !!user?.usdEnabled, !!user?.eurEnabled)}
                    className="font-mono"
                    value={salePaymentMethod.efectivo || 0}
                    onValueChange={v => {
                      setSalePaymentMethod(prev => ({...prev, efectivo: v}));
                      setPaymentError(null);
                      setPaymentWarning(null);
                    }}
                    onClamp={showPaymentClampWarning}
                    onFocus={(e) => e.target.select()}
                    placeholder="0.00"
                  />
                </div>
                {user?.cupTransferEnabled && !chargeInUsd && (
                <div>
                  <label className="text-xs text-text-secondary block mb-1">Transferencia (CUP)</label>
                  <NumberInput
                    min={0}
                    max={calculateFieldMax('transferencia', salePaymentMethod, total, user?.usdRate || 0, user?.eurRate || 0, !!user?.cupTransferEnabled, !!user?.usdEnabled, !!user?.eurEnabled)}
                    className="font-mono"
                    value={salePaymentMethod.transferencia || 0}
                    onValueChange={v => {
                      setSalePaymentMethod(prev => ({...prev, transferencia: v}));
                      setPaymentError(null);
                      setPaymentWarning(null);
                    }}
                    onClamp={showPaymentClampWarning}
                    onFocus={(e) => e.target.select()}
                    placeholder="0.00"
                  />
                </div>
                )}
                {(user?.usdEnabled || chargeInUsd) && (
                <div>
                  <label className="text-xs text-text-secondary block mb-1">{chargeInUsd ? 'USD a cobrar' : 'USD'} (1 USD = {user?.usdRate} CUP)</label>
                  <NumberInput
                    min={0}
                    max={chargeInUsd ? usdTotal : calculateFieldMax('usd', salePaymentMethod, total, user?.usdRate || 0, user?.eurRate || 0, !!user?.cupTransferEnabled, !!user?.usdEnabled, !!user?.eurEnabled)}
                    className="font-mono"
                    value={salePaymentMethod.usd || 0}
                    onValueChange={v => {
                      setSalePaymentMethod(prev => ({...prev, usd: v}));
                      setPaymentError(null);
                      setPaymentWarning(null);
                    }}
                    onClamp={showPaymentClampWarning}
                    onFocus={(e) => e.target.select()}
                    placeholder="0.00"
                  />
                </div>
                )}
                {user?.eurEnabled && !chargeInUsd && (
                <div>
                  <label className="text-xs text-text-secondary block mb-1">EUR (1 EUR = {user.eurRate} CUP)</label>
                  <NumberInput
                    min={0}
                    max={calculateFieldMax('eur', salePaymentMethod, total, user?.usdRate || 0, user?.eurRate || 0, !!user?.cupTransferEnabled, !!user?.usdEnabled, !!user?.eurEnabled)}
                    className="font-mono"
                    value={salePaymentMethod.eur || 0}
                    onValueChange={v => {
                      setSalePaymentMethod(prev => ({...prev, eur: v}));
                      setPaymentError(null);
                      setPaymentWarning(null);
                    }}
                    onClamp={showPaymentClampWarning}
                    onFocus={(e) => e.target.select()}
                    placeholder="0.00"
                  />
                </div>
                )}
              </div>
              {paymentError && (
                <div className="mt-3 p-3 rounded-lg bg-danger/10 border border-danger/30">
                  <p className="text-sm text-danger font-medium">{paymentError}</p>
                </div>
              )}
              {paymentWarning && (
                <div className="mt-3 p-3 rounded-lg bg-warning/10 border border-warning/30">
                  <p className="text-sm text-warning font-medium">{paymentWarning}</p>
                </div>
              )}
              <div className="mt-3 pt-2 border-t border-border/30 flex justify-between text-sm">
                <span className="text-text-secondary">Total registrado:</span>
                <span className="font-mono text-text">
                  ${formatNumber((Number(user?.usdEnabled ? salePaymentMethod.usd : 0) || 0) * (Number(user?.usdRate) || 0) + (Number(user?.eurEnabled ? salePaymentMethod.eur : 0) || 0) * (Number(user?.eurRate) || 0) + (Number(salePaymentMethod.efectivo) || 0) + (Number(user?.cupTransferEnabled ? salePaymentMethod.transferencia : 0) || 0), 6)}
                </span>
              </div>
            </div>
            )}

            <div className="mb-4 md:mb-6 text-sm text-text-secondary bg-surface-hover p-3 rounded-lg">
              <p><span className="font-medium text-text">Vendedor:</span> {sellerName}</p>
              <p><span className="font-medium text-text">Tipo:</span> {saleType === 'SALON' ? 'En Salón' : saleType === 'DOMICILIO' ? 'A Domicilio' : saleType === 'BAR' ? 'Bar' : saleType === 'VENTA_RAPIDA' ? 'Venta Rápida' : 'Venta'}</p>
            </div>

            <div className="mb-3 md:mb-4 p-3 bg-surface-hover rounded-lg">
              <div className="flex items-center justify-between mb-1 md:mb-2">
                <label className="text-sm font-medium text-text">Cliente:</label>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs text-primary hover:text-primary/80"
                  onClick={() => setShowNewPendingModal(true)}
                >
                  <PlusCircle className="h-3 w-3 mr-1" />
                  Nueva Cuenta
                </Button>
              </div>
              <select
                value={selectedPendingAccount}
                onChange={e => setSelectedPendingAccount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-border/50 bg-bg text-text text-sm"
              >
                <option value="">Venta directa (sin cuenta)</option>
                {pendingAccounts.map(account => (
                  <option key={account.id} value={account.id}>
                    {account.client_name} (${(account.total_amount || 0).toFixed(2)})
                  </option>
                ))}
              </select>
              <p className="text-xs text-text-secondary mt-1">
                Seleccione una cuenta pendiente para cobrarla, o «Venta directa» para vender sin cuenta.
              </p>
            </div>

            {selectedPendingAccount && (() => {
              const selectedAccount = pendingAccounts.find(a => a.id === selectedPendingAccount);
              const accountItems = selectedAccount ? selectedAccount.items : [];
              return selectedAccount && accountItems.length > 0 ? (
                <div className="mb-3 md:mb-4 p-3 bg-surface-hover rounded-lg border border-border/30">
                  <p className="text-sm font-medium text-text mb-2">
                    Pedidos de {selectedAccount.client_name}:
                  </p>
                  <div className="space-y-2 max-h-40 sm:max-h-56 overflow-y-auto">
                    {accountItems.map((item: any, index: number) => (
                      <div key={`${item.product_id}-${index}`} className="flex justify-between text-sm">
                        <span className="text-text">{item.quantity}x {item.product_name}</span>
                        <span className="font-mono text-text-secondary">${item.subtotal.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between font-bold text-text mt-2 pt-2 border-t border-border/50">
                    <span>Total:</span>
                    <span className="font-mono text-primary">${selectedAccount.total_amount.toFixed(2)}</span>
                  </div>
                </div>
              ) : null;
            })()}

            {pendingAccounts && pendingAccounts.length > 0 && (
              <div className="mb-3 md:mb-4 p-3 bg-warning/10 rounded-lg border border-warning/30">
                <p className="text-xs font-medium text-warning mb-2">Cuentas Pendientes</p>
                <div className="space-y-2 max-h-32 sm:max-h-48 overflow-y-auto">
                  {pendingAccounts.map(account => {
                    const accountItems = account.items || [];
                    return (
                      <div key={account.id} className="flex items-center justify-between text-xs p-2 bg-surface rounded">
                        <div className="flex-1">
                          <p className="font-medium text-text">{account.client_name}</p>
                          <p className="text-text-secondary">
{accountItems.length} productos - ${(account.total_amount || 0).toFixed(2)}
                          </p>
                        </div>
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            className="h-6 text-xs bg-success hover:bg-success/80"
                            onClick={() => {
                              const selectedEmp = employees.find(e => e.id === employeeId);
                              setSelectedAccountForCharge({
                                ...account,
                                employeeId: employeeId || user?.id || '',
                                employeeName: selectedEmp ? selectedEmp.name : (user?.name || 'Vendedor')
                              });
                              setChargeBreakdown({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                              setShowChargeMixModal(true);
                            }}
                          >
                            Cobrar
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 text-xs text-danger border-danger hover:bg-danger/10"
                            onClick={() => {
                              setPendingCancelAccount(account);
                            }}
                          >
                            X
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setShowPreview(false);
                  setPaymentError(null);
                  setPaymentWarning(null);
                  setSalePaymentMethod({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                }}
              >
                Cancelar
              </Button>
              {selectedPendingAccount ? (
                <Button
                  className="flex-1 gap-2"
                  onClick={async () => {
                    if (cart.length === 0) {
                      toast.error('Agregue productos al carrito');
                      return;
                    }
                    const items = cart.map(item => ({
                      product_id: item.product_id,
                      product_name: item.name,
                      quantity: item.quantity,
                      unit_price: item.price,
                      subtotal: itemNet(item),
                      is_recipe: item.is_recipe || false,
                      recipe_snapshot: item.recipe_snapshot || undefined,
                    }));
                    const accountExists = pendingAccounts.some(a => a.id === selectedPendingAccount);
                    if (!accountExists) {
                      toast.error('La cuenta ya no está disponible. Seleccione o cree una nueva.');
                      setSelectedPendingAccount('');
                      return;
                    }
                    const result = await addItemsToPendingAccount(selectedPendingAccount, items, isAccountHouse, saleType);
                    if (result.success) {
                      const cartItems = cart.map(item => ({
                        name: item.name,
                        quantity: item.quantity,
                        unitPrice: item.price,
                        subtotal: itemNet(item)
                      }));
                      const totalItems = cartItems.reduce((sum, item) => sum + item.subtotal, 0);
                      
                      setCart([]);
                      setShowPreview(false);
                      setPaymentError(null);
                      setPaymentWarning(null);
                      setSalePaymentMethod({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                      toast.success('Productos agregados a la cuenta');

                      if (user?.generateTicket && cartItems.length > 0) {
                        const selectedEmployee = employees.find(e => e.id === employeeId);
                        const empName = selectedEmployee ? selectedEmployee.name : (user.name || 'Vendedor');
                        setPreticketData({
                          items: cartItems,
                          total: totalItems,
                          employeeName: empName,
                          businessName: user.businessName || 'Mi Negocio',
                          saleLabel: 'Cuenta Pendiente',
                          isPreticket: true,
                          isPendingAccount: true,
                          employeeRole: selectedEmployee ? selectedEmployee.role : (user.name ? 'Dueño' : ''),
                          date: new Date(closingDate + 'T' + new Date().toTimeString().slice(0,8))
                        });
                        setShowPreticket(true);
                      }
                    } else {
                      toast.error(result.error || 'Error al agregar productos');
                    }
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Agregar a Cuenta
                </Button>
              ) : (
                <Button
                  className="flex-1 gap-2"
                  onClick={confirmSale}
                >
                  <CreditCard className="h-4 w-4" />
                  Confirmar Venta
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Popover de ingredientes faltantes para recetas agotadas */}
      {infoRecipe && infoRecipe.missingIngredients && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={() => setInfoRecipe(null)}>
          <div className="w-full max-w-sm rounded-2xl border border-border/50 bg-surface p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-text">Falta para "{infoRecipe.name}"</h3>
              <button onClick={() => setInfoRecipe(null)} className="text-text-secondary hover:text-text transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="space-y-3">
              {infoRecipe.missingIngredients.map((mi: any) => (
                <li key={mi.productId} className="flex items-start gap-2 text-sm border-b border-border/30 pb-2 last:border-0 last:pb-0">
                  <AlertCircle className="h-4 w-4 text-amber-500 mt-0.5 flex-shrink-0" />
                  <div>
                    <span className="font-medium text-text">{mi.productName}</span>
                    <span className="text-text-secondary"> — 0 {mi.unit} en tránsito</span>
                    <br />
                    <span className="text-xs text-text-secondary">Requiere {mi.needed} {mi.unit} por plato</span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-text-secondary text-center">
              Registre un "Movimiento de Salida" para estos productos y aparecerán en "Tránsito".
            </p>
          </div>
        </div>
      )}

      {/* Cierre de Caja Modal */}
      {showClosingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm modal-backdrop">
          <div className="w-full max-w-md max-h-[95vh] md:max-h-[85vh] overflow-y-auto overscroll-contain rounded-2xl border border-border/50 bg-surface p-3 md:p-6 shadow-2xl">
            <div className="mb-4 md:mb-6 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-text">Cierre de Caja</h2>
                <p className="text-sm text-text-secondary">{closingDate}{doubleShiftEnabled ? ` · Turno ${targetShift}` : ''}</p>
              </div>
              <button
                onClick={() => setShowClosingModal(false)}
                className="rounded-full p-2 text-text-secondary hover:bg-surface-hover hover:text-text transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2 md:space-y-3 rounded-xl bg-bg/50 p-3 md:p-4 mb-4 md:mb-6">
              <div className="flex justify-between text-sm">
                <span className="text-text-secondary">Ventas registradas:</span>
                <span className="font-mono text-text">{closingSales.length}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-text-secondary">Total Ventas:</span>
                <span className="font-mono text-text">${todayTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm text-danger">
                <span>Descuentos:</span>
                <span className="font-mono">-${todayDiscounts.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm text-text-secondary">
                <span>Devoluciones:</span>
                <span className="font-mono">$${todayRefunds.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-lg font-bold border-t border-border/50 pt-2">
                <span className="text-text">Total en Caja:</span>
                <span className="font-mono text-primary">${closingAmount.toFixed(2)}</span>
              </div>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-text-secondary block mb-1">Fondo inicial</label>
                <Input
                  type="number"
                  min={0}
                  className="font-mono"
                  value={openingCash || ''}
                  onChange={e => setOpeningCash(Number(e.target.value) || 0)}
                  placeholder="Fondo"
                />
              </div>
              <div>
                <label className="text-xs text-text-secondary block mb-1">Retiros de caja</label>
                <Input
                  type="number"
                  min={0}
                  className="font-mono"
                  value={cashWithdrawals || ''}
                  onChange={e => setCashWithdrawals(Number(e.target.value) || 0)}
                  placeholder="Retiro"
                />
              </div>
              <div>
                <label className="text-xs text-text-secondary block mb-1">Ingresos de caja</label>
                <Input
                  type="number"
                  min={0}
                  className="font-mono"
                  value={cashDeposits || ''}
                  onChange={e => setCashDeposits(Number(e.target.value) || 0)}
                  placeholder="Ingreso"
                />
              </div>
              <div>
                <label className="text-xs text-text-secondary block mb-1">Propinas (aparte)</label>
                <Input
                  type="number"
                  min={0}
                  className="font-mono"
                  value={cashTips || ''}
                  onChange={e => setCashTips(Number(e.target.value) || 0)}
                  placeholder="Propina"
                />
              </div>
            </div>

            <p className="mb-4 text-[11px] leading-relaxed text-text-secondary">
              <strong>Fondo inicial:</strong> efectivo con el que abre el turno. <strong>Retiros:</strong> dinero que se saca de la caja. <strong>Ingresos:</strong> dinero que se agrega. <strong>Propinas:</strong> se registran aparte y no modifican el efectivo esperado.
            </p>

            {closingSales.length > 0 && (
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-text mb-2">Ventas del turno</h3>
                <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                  {closingSales.map((sale: any) => (
                    <div key={sale.id} className="flex items-center justify-between gap-2 rounded border border-border bg-bg px-2 py-1">
                      <span className="font-mono text-[11px] text-text-secondary">
                        {new Date(sale.date).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} · ${Number(sale.total).toFixed(2)}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openReturnModal(sale)}
                          className="rounded p-1 text-text-secondary hover:bg-primary/10 hover:text-primary"
                          title="Devolver"
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => { setVoidTarget(sale); setVoidReason(''); }}
                          className="rounded p-1 text-text-secondary hover:bg-danger/10 hover:text-danger"
                          title="Anular venta"
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mb-4">
              <h3 className="text-sm font-semibold text-text mb-3">Desgloce por Moneda</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-text-secondary block mb-1">CUP Efectivo</label>
                  <Input
                    type="number"
                    min={0}
                    className="font-mono"
                    value={currencyBreakdown.cupEfectivo || ''}
                    onChange={e => setCurrencyBreakdown({...currencyBreakdown, cupEfectivo: Number(e.target.value)})}
                    placeholder="0.00"
                  />
                </div>
                {user?.cupTransferEnabled && (
                <div>
                  <label className="text-xs text-text-secondary block mb-1">CUP Transferencia</label>
                  <Input
                    type="number"
                    min={0}
                    className="font-mono"
                    value={currencyBreakdown.cupTransfer || ''}
                    onChange={e => setCurrencyBreakdown({...currencyBreakdown, cupTransfer: Number(e.target.value)})}
                    placeholder="0.00"
                  />
                </div>
                )}
                {user?.usdEnabled && (
                <div>
                  <label className="text-xs text-text-secondary block mb-1">USD</label>
                  <Input
                    type="number"
                    min={0}
                    className="font-mono"
                    value={currencyBreakdown.usd || ''}
                    onChange={e => setCurrencyBreakdown({...currencyBreakdown, usd: Number(e.target.value)})}
                    placeholder="0.00"
                  />
                </div>
                )}
                {user?.eurEnabled && (
                <div>
                  <label className="text-xs text-text-secondary block mb-1">EUR</label>
                  <Input
                    type="number"
                    min={0}
                    className="font-mono"
                    value={currencyBreakdown.eur || ''}
                    onChange={e => setCurrencyBreakdown({...currencyBreakdown, eur: Number(e.target.value)})}
                    placeholder="0.00"
                  />
                </div>
                )}
              </div>
            </div>

            <div className="mb-4">
              <label className="text-xs font-medium text-text-secondary block mb-1">Notas (opcional)</label>
              <textarea
                className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none resize-none"
                rows={2}
                value={closingNotes}
                onChange={e => setClosingNotes(e.target.value)}
                placeholder="Observaciones del cierre..."
              />
            </div>

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => setShowClosingModal(false)}
              >
                Cancelar
              </Button>
              <Button
                className="flex-1 gap-2"
                onClick={() => {
                  if (closingLoading) return;
                  safeExecute(
                    () => confirmClosing(false),
                    setClosingLoading,
                    () => {
                      setShowClosingModal(false);
                      getDailyClosings().catch(() => {});
                    },
                    `Cierre de caja del ${closingDate} registrado`
                  );
                }}
                disabled={closingLoading}
              >
                <DollarSign className="h-4 w-4" />
                {closingLoading ? 'Registrando...' : 'Confirmar Cierre'}
              </Button>
            </div>
          </div>
</div>
        )}
      
      {showCashModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border/50 bg-surface p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold text-text">Movimiento de caja</h2>
              <button onClick={() => setShowCashModal(false)} className="rounded-full p-2 text-text-secondary hover:bg-surface-hover">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-text-secondary block mb-1">Tipo</label>
                <select
                  value={cashForm.type}
                  onChange={e => setCashForm({ ...cashForm, type: e.target.value as 'RETIRO' | 'INGRESO' | 'PROPINA' })}
                  className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                >
                  <option value="RETIRO">Retiro de caja</option>
                  <option value="INGRESO">Ingreso de caja</option>
                  <option value="PROPINA">Propina</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-text-secondary block mb-1">Monto (CUP)</label>
                <Input
                  type="number"
                  min={0}
                  className="font-mono"
                  value={cashForm.amount || ''}
                  onChange={e => setCashForm({ ...cashForm, amount: Number(e.target.value) || 0 })}
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="text-xs text-text-secondary block mb-1">Nota (opcional)</label>
                <textarea
                  rows={2}
                  value={cashForm.note}
                  onChange={e => setCashForm({ ...cashForm, note: e.target.value })}
                  className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                  placeholder="Ej: pago a proveedor, propina del turno…"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowCashModal(false)}>Cancelar</Button>
              <Button onClick={saveCashMovement}>Registrar</Button>
            </div>
          </div>
        </div>
      )}

      {showScanner && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-border/50 bg-surface p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold text-text">Escanear código</h2>
              <button onClick={() => setShowScanner(false)} aria-label="Cerrar escáner" className="rounded-full p-2 text-text-secondary hover:bg-surface-hover">
                <X className="h-5 w-5" />
              </button>
            </div>
            <video ref={scannerVideoRef} className="w-full rounded-xl bg-black" autoPlay muted playsInline />
            <p className="mt-2 text-xs text-text-secondary">
              Acerque el código a la cámara. En tablets por LAN la cámara requiere HTTPS; use un lector USB.
            </p>
          </div>
        </div>
      )}

      {voidTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-border/50 bg-surface p-5 shadow-2xl">
            <h2 className="text-lg font-bold text-text">Anular venta</h2>
            <p className="mt-1 text-sm text-text-secondary">
              Total: ${Number(voidTarget.total).toFixed(2)}. Se repondrá el stock y quedará registrada la anulación.
            </p>
            <textarea
              className="mt-3 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
              rows={3}
              placeholder="Motivo de la anulación (obligatorio)"
              value={voidReason}
              onChange={e => setVoidReason(e.target.value)}
            />
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setVoidTarget(null)}>Cancelar</Button>
              <Button variant="destructive" onClick={confirmVoid}>Anular venta</Button>
            </div>
          </div>
        </div>
      )}

      {returnTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-border/50 bg-surface p-5 shadow-2xl">
            <h2 className="text-lg font-bold text-text">Devolver venta</h2>
            <p className="mt-1 text-sm text-text-secondary">Marque los ítems devueltos. Puede reponerlos al stock o registrarlos como merma.</p>
            <div className="mt-3 space-y-2">
              {returnItems.map((item, index) => (
                <div key={item.sale_item_id} className="rounded-lg border border-border bg-bg p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm text-text">{item.name}</span>
                    <span className="font-mono text-xs text-text-secondary">máx. {item.max}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={item.max}
                      step="1"
                      value={item.quantity}
                      onChange={e => {
                        const value = Math.max(0, Math.min(item.max, Number(e.target.value) || 0));
                        setReturnItems(current => current.map((it, i) => i === index ? { ...it, quantity: value } : it));
                      }}
                      className="w-20 rounded border border-border bg-bg px-2 py-1 text-center font-mono text-sm text-text"
                    />
                    <label className="flex items-center gap-1 text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        checked={item.restock}
                        onChange={e => setReturnItems(current => current.map((it, i) => i === index ? { ...it, restock: e.target.checked } : it))}
                      />
                      Reponer al stock
                    </label>
                  </div>
                </div>
              ))}
            </div>
            <textarea
              className="mt-3 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
              rows={2}
              placeholder="Motivo de la devolución (opcional)"
              value={returnReason}
              onChange={e => setReturnReason(e.target.value)}
            />
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReturnTarget(null)}>Cancelar</Button>
              <Button onClick={confirmReturn}>Registrar devolución</Button>
            </div>
          </div>
        </div>
      )}

      {showTicket && ticketData && (
        <TicketView
          ticketData={ticketData}
          onClose={() => setShowTicket(false)}
        />
      )}

      {showPreticket && preticketData && (
        <TicketView
          ticketData={preticketData}
          onClose={() => setShowPreticket(false)}
          isPreticket={true}
        />
      )}

      {showNewPendingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm modal-backdrop">
          <div className="w-full max-w-md max-h-[95vh] md:max-h-[85vh] overflow-y-auto overscroll-contain rounded-2xl border border-border/50 bg-surface p-3 md:p-6 shadow-2xl">
            <div className="mb-4 md:mb-6 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-text">Nueva Cuenta Pendiente</h2>
                <p className="text-sm text-text-secondary">Ingrese el nombre del cliente</p>
              </div>
              <button
                onClick={() => { setShowNewPendingModal(false); setNewPendingName(''); }}
                className="rounded-full p-2 text-text-secondary hover:bg-surface-hover hover:text-text transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 md:mb-6">
              <label className="text-sm font-medium text-text mb-2 block">Nombre del Cliente</label>
              <Input
                value={newPendingName}
                onChange={e => setNewPendingName(e.target.value)}
                placeholder="Ej: Mesa 3, Juan Pérez, Cliente mostrador..."
                autoFocus
              />
            </div>

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => { setShowNewPendingModal(false); setNewPendingName(''); }}
              >
                Cancelar
              </Button>
              <Button
                className="flex-1 gap-2"
                disabled={isCreatingPending}
                onClick={async () => {
                  if (!newPendingName.trim()) {
                    toast.error('Ingrese un nombre para el cliente');
                    return;
                  }
                  if (isCreatingPending) return;
                  
                  setIsCreatingPending(true);
                  try {
                    const result = await createPendingAccount(newPendingName.trim());
                    if (result.success) {
                      if (result.accountId) {
                        setSelectedPendingAccount(result.accountId);
                      }
                      setShowNewPendingModal(false);
                      setNewPendingName('');
                      toast.success('Cuenta creada');
                    } else {
                      toast.error(result.error || 'Error al crear cuenta');
                    }
                  } catch (error: any) {
                    if (import.meta.env.DEV) console.error('Error:', error);
      toast.error('Error de conexión. Intente de nuevo.');
                  } finally {
                    setIsCreatingPending(false);
                  }
                }}
              >
                {isCreatingPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {isCreatingPending ? 'Creando...' : 'Crear Cuenta'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Cobro Mixto */}
      {showChargeMixModal && selectedAccountForCharge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm modal-backdrop">
          <div className="w-full max-w-md rounded-2xl border border-border/50 bg-surface p-6 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-text">Cobrar Cuenta</h2>
                <p className="text-sm text-text-secondary">{selectedAccountForCharge.client_name}</p>
              </div>
              <button
                onClick={() => {
                  setShowChargeMixModal(false);
                  setSelectedAccountForCharge(null);
                  setChargeBreakdown({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                  setIsProcessingCharge(false);
                }}
                className="rounded-full p-2 text-text-secondary hover:bg-surface-hover hover:text-text transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 p-4 rounded-xl bg-bg/50">
              <div className="flex justify-between text-lg font-bold">
                <span className="text-text">Total a cobrar:</span>
                <span className="font-mono text-primary">${(selectedAccountForCharge.total_amount || 0).toFixed(2)}</span>
              </div>
            </div>

            <div className="space-y-4 mb-6">
              <div>
                <label className="text-sm text-text-secondary block mb-1">Efectivo (CUP)</label>
                <NumberInput
                  min={0}
                  max={calculateFieldMax('efectivo', chargeBreakdown, selectedAccountForCharge.total_amount || 0, user?.usdRate || 0, user?.eurRate || 0, !!user?.cupTransferEnabled, !!user?.usdEnabled, !!user?.eurEnabled)}
                  className="font-mono"
                  value={chargeBreakdown.efectivo || 0}
                  onValueChange={v => setChargeBreakdown(prev => ({...prev, efectivo: v}))}
                  onClamp={showPaymentClampWarning}
                  placeholder="0.00"
                />
              </div>
              {user?.cupTransferEnabled && (
              <div>
                <label className="text-sm text-text-secondary block mb-1">Transferencia (CUP)</label>
                <NumberInput
                  min={0}
                  max={calculateFieldMax('transferencia', chargeBreakdown, selectedAccountForCharge.total_amount || 0, user?.usdRate || 0, user?.eurRate || 0, !!user?.cupTransferEnabled, !!user?.usdEnabled, !!user?.eurEnabled)}
                  className="font-mono"
                  value={chargeBreakdown.transferencia || 0}
                  onValueChange={v => setChargeBreakdown(prev => ({...prev, transferencia: v}))}
                  onClamp={showPaymentClampWarning}
                  placeholder="0.00"
                />
              </div>
              )}
              {user?.usdEnabled && (
              <div>
                <label className="text-sm text-text-secondary block mb-1">USD (1 USD = {user.usdRate} CUP)</label>
                <NumberInput
                  min={0}
                  max={calculateFieldMax('usd', chargeBreakdown, selectedAccountForCharge.total_amount || 0, user?.usdRate || 0, user?.eurRate || 0, !!user?.cupTransferEnabled, !!user?.usdEnabled, !!user?.eurEnabled)}
                  className="font-mono"
                  value={chargeBreakdown.usd || 0}
                  onValueChange={v => setChargeBreakdown(prev => ({...prev, usd: v}))}
                  onClamp={showPaymentClampWarning}
                  placeholder="0.00"
                />
              </div>
              )}
              {user?.eurEnabled && (
              <div>
                <label className="text-sm text-text-secondary block mb-1">EUR (1 EUR = {user.eurRate} CUP)</label>
                <NumberInput
                  min={0}
                  max={calculateFieldMax('eur', chargeBreakdown, selectedAccountForCharge.total_amount || 0, user?.usdRate || 0, user?.eurRate || 0, !!user?.cupTransferEnabled, !!user?.usdEnabled, !!user?.eurEnabled)}
                  className="font-mono"
                  value={chargeBreakdown.eur || 0}
                  onValueChange={v => setChargeBreakdown(prev => ({...prev, eur: v}))}
                  onClamp={showPaymentClampWarning}
                  placeholder="0.00"
                />
              </div>
              )}
              <div className="pt-2 border-t border-border">
                <div className="flex justify-between text-sm">
                  <span className="text-text-secondary">Total registrado:</span>
                  <span className="font-mono text-text">${formatNumber((Number(user?.usdEnabled ? chargeBreakdown.usd : 0) || 0) * (Number(user?.usdRate) || 0) + (Number(user?.eurEnabled ? chargeBreakdown.eur : 0) || 0) * (Number(user?.eurRate) || 0) + (Number(chargeBreakdown.efectivo) || 0) + (Number(user?.cupTransferEnabled ? chargeBreakdown.transferencia : 0) || 0), 6)}</span>
                </div>
                {(() => {
                  const totalPaid = Math.round(((Number(user?.usdEnabled ? chargeBreakdown.usd : 0) || 0) * (Number(user?.usdRate) || 0)
                    + (Number(user?.eurEnabled ? chargeBreakdown.eur : 0) || 0) * (Number(user?.eurRate) || 0)
                    + (Number(chargeBreakdown.efectivo) || 0)
                    + (Number(user?.cupTransferEnabled ? chargeBreakdown.transferencia : 0) || 0)) * 1e6) / 1e6;
                  const accountTotal = Math.round((selectedAccountForCharge?.total_amount || 0) * 1e6) / 1e6;
                  const excedente = Math.round((totalPaid - accountTotal) * 1e6) / 1e6;
                  if (excedente > 0.000001) {
                    return (
                      <p className="text-xs text-warning mt-2 flex items-start gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>Excedente de <span className="font-mono font-semibold">${formatNumber(excedente, 6)}</span>: se registrará como cambio/devuelta, no como venta.</span>
                      </p>
                    );
                  }
                  return null;
                })()}
              </div>
            </div>

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setShowChargeMixModal(false);
                  setSelectedAccountForCharge(null);
                  setChargeBreakdown({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                  setIsProcessingCharge(false);
                }}
              >
                Cancelar
              </Button>
              <Button
                className="flex-1 gap-2"
                onClick={async () => {
                  if (isProcessingCharge) return;
                  setIsProcessingCharge(true);
                  
                  try {
                    const totalPaid = Math.round((chargeBreakdown.efectivo + 
                      (user?.cupTransferEnabled ? chargeBreakdown.transferencia : 0) + 
                      (user?.usdEnabled ? chargeBreakdown.usd * (user?.usdRate || 0) : 0) +
                      (user?.eurEnabled ? chargeBreakdown.eur * (user?.eurRate || 0) : 0)) * 1e6) / 1e6;
                    const accountTotal = Math.round((selectedAccountForCharge.total_amount || 0) * 1e6) / 1e6;
                    if (totalPaid < accountTotal) {
                      toast.error('El total pagado es menor al total de la cuenta');
                      setIsProcessingCharge(false);
                      return;
                    }
                    const selectedEmp = employees.find(e => e.id === employeeId);
                    const paymentMethodStr = `Efectivo: ${chargeBreakdown.efectivo}${user?.cupTransferEnabled ? `, Transfer: ${chargeBreakdown.transferencia}` : ''}${user?.usdEnabled ? `, USD: ${chargeBreakdown.usd}` : ''}${user?.eurEnabled ? `, EUR: ${chargeBreakdown.eur}` : ''}`;
                    const result = await chargePendingAccount(
                      selectedAccountForCharge.id,
                      employeeId || user?.id || '',
                      selectedEmp ? selectedEmp.name : (user?.name || 'Vendedor'),
                      closingDate,
                      paymentMethodStr,
                      chargeBreakdown.efectivo || 0,
                      chargeBreakdown.transferencia || 0,
                      chargeBreakdown.usd || 0,
                      chargeBreakdown.eur || 0
                    );
                    if (result.success) {
                      try {
                        toast.success('Cuenta cobrada');
                        const isAccHouse = selectedAccountForCharge.is_account_house;
                        if (navigator.onLine) {
                          try {
                            await useDatabaseStore.getState().logAction('sales', 'COBRO', {
                              client_name: selectedAccountForCharge.client_name,
                              total: accountTotal,
                              payment_method: paymentMethodStr,
                              is_account_house: isAccHouse
                            });
                          } catch (logErr) {
                            if (import.meta.env.DEV) console.warn('[logAction] Error (offline?):', logErr);
                          }
                        }
                        setTicketData({
                          items: (selectedAccountForCharge.items || []).map((item: any) => ({
                            name: item.product_name,
                            quantity: item.quantity,
                            unitPrice: item.unit_price,
                            subtotal: item.subtotal
                          })),
                          total: isAccHouse ? 0 : accountTotal,
                          employeeName: selectedEmp ? selectedEmp.name : (user?.name || 'Vendedor'),
                          businessName: user?.businessName || 'Mi Negocio',
                          ticketMessage: user?.ticketMessage || '¡Gracias por su visita!',
                          saleType: selectedAccountForCharge.sale_type || 'SALON',
                          isAccountHouse: isAccHouse,
                          paymentBreakdown: chargeBreakdown,
                          employeeRole: selectedEmp ? selectedEmp.role : (user?.name ? 'Dueño' : ''),
                          date: new Date(closingDate + 'T' + new Date().toTimeString().slice(0,8))
                        });
                        setShowTicket(true);
                        setSelectedAccountForCharge(null);
                        setSelectedPendingAccount('');
                        setChargeBreakdown({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                      } catch (successErr) {
                        if (import.meta.env.DEV) console.error('[SalesView] Error en flujo success:', successErr);
                        setSelectedAccountForCharge(null);
                        setSelectedPendingAccount('');
                        setChargeBreakdown({ efectivo: 0, transferencia: 0, usd: 0, eur: 0 });
                      } finally {
                        setShowChargeMixModal(false);
                        setIsProcessingCharge(false);
                      }
                    } else {
                      toast.error(result.error || 'Error al cobrar');
                      setIsProcessingCharge(false);
                    }
                  } catch (err) {
                    if (import.meta.env.DEV) console.error('[SalesView] Error en cobro:', err);
                    toast.error('Error al procesar el cobro');
                    setIsProcessingCharge(false);
                  }
                }}
              >
                {isProcessingCharge ? 'Cobrando...' : 'Confirmar Cobro'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Justificación para Cancelar */}
      {showCancelJustModal && selectedAccountForCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm modal-backdrop">
          <div className="w-full max-w-md rounded-2xl border border-border/50 bg-surface p-6 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-text">Cancelar Cuenta</h2>
                <p className="text-sm text-text-secondary">{selectedAccountForCancel.client_name}</p>
              </div>
              <button
                onClick={() => setShowCancelJustModal(false)}
                className="rounded-full p-2 text-text-secondary hover:bg-surface-hover hover:text-text transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 p-4 rounded-xl bg-danger/10 border border-danger/30">
              <p className="text-sm text-danger">
                La cuenta será cancelada y no se descontará del inventario.
              </p>
            </div>

            <div className="mb-6">
              <label className="text-sm font-medium text-text mb-2 block">Motivo de cancelación *</label>
              <textarea
                className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none resize-none"
                rows={3}
                value={cancelJustification}
                onChange={e => setCancelJustification(e.target.value)}
                placeholder="Ej: Cliente no pagó, Deuda condonada, Cliente se fue del país..."
                required
              />
            </div>

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => setShowCancelJustModal(false)}
              >
                Volver
              </Button>
              <Button
                className="flex-1 gap-2 bg-danger hover:bg-danger/80"
                disabled={!cancelJustification.trim()}
                onClick={async () => {
                  const result = await useDatabaseStore.getState().deletePendingAccount(selectedAccountForCancel.id);
                  if (result.success) {
                    if (navigator.onLine) {
                      try {
                        await useDatabaseStore.getState().logAction('sales', 'CANCELAR_CUENTA', {
                          client_name: selectedAccountForCancel.client_name,
                          total: selectedAccountForCancel.total_amount || 0,
                          justification: cancelJustification
                        });
                      } catch (logErr) {
                        if (import.meta.env.DEV) console.warn('[logAction] Error (offline?):', logErr);
                      }
                    }
                    toast.success('Cuenta cancelada');
                    setShowCancelJustModal(false);
                  } else {
                    toast.error(result.error || 'Error');
                  }
                }}
              >
                Cancelar Cuenta
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Advertencia de Cierre - Diseño Profesional */}
      {showClosingWarning && closingWarningData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm modal-backdrop">
          <div className="w-full max-w-md rounded-2xl border border-warning/50 bg-surface p-6 shadow-2xl">
            <div className="mb-6 flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-warning/20">
                <span className="text-2xl">⚠️</span>
              </div>
              <div>
                <h2 className="text-xl font-bold text-text">Desgloce No Cuadra</h2>
                <p className="text-sm text-text-secondary">Diferencia en el cierre de caja</p>
              </div>
            </div>

            <div className="mb-6 rounded-xl bg-bg/50 p-4 space-y-3">
              <div className="flex justify-between">
                <span className="text-text-secondary">Total en desglose:</span>
                <span className="font-mono font-medium text-text">${closingWarningData.breakdown.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Total de ventas:</span>
                <span className="font-mono font-medium text-text">${closingWarningData.expected.toFixed(2)}</span>
              </div>
              <div className="border-t border-border pt-2 flex justify-between">
                <span className="text-text font-medium">Diferencia:</span>
                <span className="font-mono font-bold text-danger">${Math.abs(closingWarningData.breakdown - closingWarningData.expected).toFixed(2)} CUP</span>
              </div>
            </div>

            <p className="text-sm text-text-secondary mb-6 text-center">
              El total del desglose no coincide con las ventas del día. ¿Desea continuar de todos modos?
            </p>

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setShowClosingWarning(false);
                  setClosingWarningData(null);
                }}
              >
                Corregir
              </Button>
              <Button
                className="flex-1 gap-2 bg-warning hover:bg-warning/80 text-black"
                onClick={() => {
                  setShowClosingWarning(false);
                  setClosingWarningData(null);
                  confirmClosing(true); // Skip validation since el usuario ya aceptó la advertencia
                }}
              >
                Continuar Así
              </Button>
            </div>
          </div>
        </div>
      )}
    {showEditItemModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm modal-backdrop">
          <div className="w-full max-w-sm mx-4 bg-surface rounded-xl shadow-2xl border border-border/50 p-6">
            <h3 className="text-lg font-semibold text-text mb-4">Editar Producto</h3>
            <p className="text-sm text-text-secondary mb-4">
              {editingItem?.name || editingItem?.product_name}
            </p>
              <div className="space-y-4">
              <div className="flex items-center justify-center gap-4">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => {
                    const editingItemProduct = editingItem?.product_id ? products.find(p => p.id === editingItem.product_id) : undefined;
                    const editingItemUnit = editingItemProduct?.unit;
                    const step = getUnitStep(editingItemUnit, editingItemProduct?.is_recipe);
                    setEditItemQuantity(Math.max(0.001, editItemQuantity - step));
                  }}
                >
                  <Minus className="h-4 w-4" />
                </Button>
                <Input
                  type="number"
                  min="0.001"
                  value={editItemQuantity}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setEditItemQuantity(isNaN(val) || val <= 0 ? 0.001 : val);
                  }}
                  className="w-20 text-center text-lg"
                />
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => {
                    const editingItemProduct = editingItem?.product_id ? products.find(p => p.id === editingItem.product_id) : undefined;
                    const editingItemUnit = editingItemProduct?.unit;
                    const step = getUnitStep(editingItemUnit, editingItemProduct?.is_recipe);
                    setEditItemQuantity(editItemQuantity + step);
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-center text-sm text-text-secondary">
                Total: ${((editingItem?.price || editingItem?.unit_price || 0) * editItemQuantity).toFixed(2)}
              </p>
            </div>
            <div className="flex gap-3 mt-6">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setShowEditItemModal(false);
                  setEditingItem(null);
                  setEditingItemAccountId(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                className="flex-1 gap-2"
                onClick={handleSaveEditItem}
              >
                Guardar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>

    <ConfirmDialog
      isOpen={!!pendingCancelAccount}
      onClose={() => setPendingCancelAccount(null)}
      title="Cancelar cuenta"
      description="¿Cancelar esta cuenta? No se descontará inventario."
      confirmLabel="Cancelar cuenta"
      onConfirm={async () => {
        const account = pendingCancelAccount;
        setPendingCancelAccount(null);
        if (!account) return;
        const result = await useDatabaseStore.getState().deletePendingAccount(account.id);
        if (result.success) {
          if (selectedPendingAccount === account.id) {
            setSelectedPendingAccount('');
          }
          toast.success('Cuenta cancelada');
        } else {
          toast.error(result.error || 'Error al cancelar');
        }
      }}
    />
  </>
  );
}
