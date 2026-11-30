import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { matchesDualScript } from '../utils/searchEngine';
import {
  Database,
  Table2,
  Users,
  Activity,
  Search,
  RefreshCw,
  Download,
  Lock,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  BookOpen,
  RotateCcw,
  UserPlus,
  MessageSquare,
  Clock,
  XCircle,
  Shield,
  Star,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Filter,
  X,
  ExternalLink,
  Layers,
  ListFilter,
  Calendar,
  UserCheck
} from 'lucide-react';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'https://pslibrarybackend.onrender.com';

// Natural class sorting (e.g. 5A < 5B < 9A < 10A < 11B; empty class sorted last)
function compareClassesNatural(a, b) {
  const strA = String(a || '').trim();
  const strB = String(b || '').trim();
  if (!strA && !strB) return 0;
  if (!strA) return 1;
  if (!strB) return -1;

  const matchA = strA.match(/^(\d+)\s*(.*)$/);
  const matchB = strB.match(/^(\d+)\s*(.*)$/);
  if (matchA && matchB) {
    const numDiff = parseInt(matchA[1], 10) - parseInt(matchB[1], 10);
    if (numDiff !== 0) return numDiff;
    return matchA[2].localeCompare(matchB[2], undefined, { sensitivity: 'base' });
  }
  if (matchA) return -1;
  if (matchB) return 1;
  return strA.localeCompare(strB, undefined, { numeric: true, sensitivity: 'base' });
}

function compareText(a, b) {
  return String(a || '').localeCompare(String(b || ''), undefined, {
    numeric: true,
    sensitivity: 'base'
  });
}

function formatDateTime(dateInput) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${mins}`;
}

function formatDateOnly(dateInput) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

function escapeCsvCell(val) {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename, headers, rows) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(','))
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function HistoryDatabase() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    reader,
    token,
    loading: authLoading,
    isAuthenticated,
    canAccessHistoryDatabase
  } = useAuth();
  const { t } = useTheme();

  // Main tabs: 'loans' | 'accounts' | 'actions'
  const [activeTab, setActiveTab] = useState(() => {
    const param = searchParams.get('tab');
    if (['loans', 'accounts', 'actions'].includes(param)) return param;
    return 'loans';
  });

  // Shared state
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });

  // Datasets
  const [overview, setOverview] = useState({
    totalLoans: 0,
    activeLoans: 0,
    overdueLoans: 0,
    returnedLoans: 0,
    guestLoans: 0,
    totalAccounts: 0,
    totalActions: 0,
    actionCounts: {}
  });
  const [classes, setClasses] = useState([]);
  const [loans, setLoans] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [globalActions, setGlobalActions] = useState([]);

  // Tab 1: Taken Books Spreadsheet Controls
  const [loanSearch, setLoanSearch] = useState('');
  const [loanClassFilter, setLoanClassFilter] = useState('all');
  const [loanStatusFilter, setLoanStatusFilter] = useState('all');
  const [loanAccountTypeFilter, setLoanAccountTypeFilter] = useState('all');
  const [loanDateFrom, setLoanDateFrom] = useState('');
  const [loanDateTo, setLoanDateTo] = useState('');
  const [loanSortBy, setLoanSortBy] = useState('takenAt');
  const [loanSortDir, setLoanSortDir] = useState('desc');
  const [loanPage, setLoanPage] = useState(1);
  const [loanPageSize, setLoanPageSize] = useState(25);

  // Tab 2: Accounts & Class Explorer Controls
  const [accountSearch, setAccountSearch] = useState('');
  const [accountClassFilter, setAccountClassFilter] = useState('all');
  const [accountRoleFilter, setAccountRoleFilter] = useState('all');
  const [accountSortBy, setAccountSortBy] = useState('class');
  const [accountSortDir, setAccountSortDir] = useState('asc');
  const [groupByClass, setGroupByClass] = useState(true);

  // Selected Account Detail State
  const [selectedAccountId, setSelectedAccountId] = useState(() => searchParams.get('accountId') || '');
  const [selectedAccountData, setSelectedAccountData] = useState(null);
  const [loadingAccountDetail, setLoadingAccountDetail] = useState(false);
  const [accountActionFilter, setAccountActionFilter] = useState('all');
  const [accountActionSortDir, setAccountActionSortDir] = useState('desc');
  const [accountDetailView, setAccountDetailView] = useState('timeline'); // 'timeline' | 'spreadsheet'

  // Tab 3: All Actions Log Controls
  const [actionSearch, setActionSearch] = useState('');
  const [actionClassFilter, setActionClassFilter] = useState('all');
  const [actionTypeFilter, setActionTypeFilter] = useState('all');
  const [actionDateFrom, setActionDateFrom] = useState('');
  const [actionDateTo, setActionDateTo] = useState('');
  const [actionSortBy, setActionSortBy] = useState('occurredAt');
  const [actionSortDir, setActionSortDir] = useState('desc');
  const [actionPage, setActionPage] = useState(1);
  const [actionPageSize, setActionPageSize] = useState(25);

  const authHeaders = useMemo(() => {
    const h = { 'Content-Type': 'application/json' };
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
  }, [token]);

  // Fetch all primary history datasets
  const fetchHistoryData = useCallback(async ({ fromEffect = false } = {}) => {
    if (!token || !canAccessHistoryDatabase) return;
    if (!fromEffect) {
      setLoading(true);
      setErrorMsg('');
    }
    try {
      const [overviewRes, loansRes, accountsRes, actionsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/history/overview`, { headers: authHeaders }),
        fetch(`${API_BASE_URL}/history/loans`, { headers: authHeaders }),
        fetch(`${API_BASE_URL}/history/accounts`, { headers: authHeaders }),
        fetch(`${API_BASE_URL}/history/actions`, { headers: authHeaders })
      ]);

      if (overviewRes.status === 401 || overviewRes.status === 403) {
        const errJson = await overviewRes.json().catch(() => ({}));
        throw new Error(
          errJson.error ||
            'Access denied: Only Librarians and Super Admins can access the History Database.'
        );
      }

      if (overviewRes.status === 404) {
        throw new Error(
          'History Database endpoint (/history) was not found on the active API server. Make sure the updated backend server is running/deployed.'
        );
      }

      if (!overviewRes.ok || !loansRes.ok || !accountsRes.ok || !actionsRes.ok) {
        throw new Error('Failed to load History Database records from server.');
      }

      const [overviewData, loansData, accountsData, actionsData] = await Promise.all([
        overviewRes.json(),
        loansRes.json(),
        accountsRes.json(),
        actionsRes.json()
      ]);

      setErrorMsg('');
      if (overviewData.summary) setOverview(overviewData.summary);

      const mergedClasses = Array.from(
        new Set([
          ...(overviewData.classes || []),
          ...(loansData.classes || []),
          ...(accountsData.classes || []),
          ...(actionsData.classes || [])
        ])
      ).sort(compareClassesNatural);
      setClasses(mergedClasses);

      setLoans(loansData.loans || []);
      const fetchedAccounts = accountsData.accounts || [];
      setAccounts(fetchedAccounts);
      setGlobalActions(actionsData.actions || []);

      // Auto-select first account if none chosen yet
      setSelectedAccountId((prev) => {
        if (prev) return prev;
        return fetchedAccounts.length > 0 ? fetchedAccounts[0].accountId : '';
      });
    } catch (err) {
      console.error('History database load error:', err);
      setErrorMsg(err.message || 'Unable to fetch History Database');
    } finally {
      setLoading(false);
    }
  }, [token, canAccessHistoryDatabase, authHeaders]);

  // Fetch single selected account's complete actions
  const fetchSelectedAccountActions = useCallback(
    async (accId) => {
      if (!accId || !token || !canAccessHistoryDatabase) {
        setSelectedAccountData(null);
        return;
      }
      try {
        const res = await fetch(
          `${API_BASE_URL}/history/accounts/${encodeURIComponent(accId)}/actions`,
          { headers: authHeaders }
        );
        if (res.ok) {
          const data = await res.json();
          setSelectedAccountData(data);
        } else {
          setSelectedAccountData(null);
        }
      } catch (err) {
        console.error('Failed to load account actions:', err);
      } finally {
        setLoadingAccountDetail(false);
      }
    },
    [token, canAccessHistoryDatabase, authHeaders]
  );

  useEffect(() => {
    if (!authLoading && isAuthenticated && canAccessHistoryDatabase) {
      void Promise.resolve().then(() => fetchHistoryData({ fromEffect: true }));
    }
  }, [authLoading, isAuthenticated, canAccessHistoryDatabase, fetchHistoryData]);

  useEffect(() => {
    if (selectedAccountId && isAuthenticated && canAccessHistoryDatabase) {
      void Promise.resolve().then(() => {
        setLoadingAccountDetail(true);
        return fetchSelectedAccountActions(selectedAccountId);
      });
    }
  }, [selectedAccountId, isAuthenticated, canAccessHistoryDatabase, fetchSelectedAccountActions]);

  // Trigger manual backfill sync
  const handleSyncDatabase = async () => {
    try {
      setSyncing(true);
      setNotice({ type: '', text: '' });
      const res = await fetch(`${API_BASE_URL}/history/sync`, {
        method: 'POST',
        headers: authHeaders
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Sync failed');
      }
      const r = data.result || {};
      setNotice({
        type: 'success',
        text: `History database synchronized (Accounts: +${r.accountsSynced || 0}, Loans: +${r.loansSynced || 0}, Reviews: +${r.reviewsSynced || 0}).`
      });
      await fetchHistoryData();
      if (selectedAccountId) {
        await fetchSelectedAccountActions(selectedAccountId);
      }
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to sync history database' });
    } finally {
      setSyncing(false);
    }
  };

  // Switch tab & sync URL param
  const handleSwitchTab = (tab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  // Jump from a loan/action row directly to a chosen account in Tab 2
  const handleInspectAccount = (accountId) => {
    if (!accountId) return;
    setSelectedAccountId(accountId);
    setAccountActionFilter('all');
    setActiveTab('accounts');
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'accounts');
    next.set('accountId', accountId);
    setSearchParams(next, { replace: true });
  };

  // Action metadata helper (badge label, icon, colors)
  const getActionMeta = useCallback(
    (type) => {
      switch (type) {
        case 'account_created':
          return {
            label: t('history.actionCreated', 'Account Created'),
            icon: UserPlus,
            badgeClass: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
            dotClass: 'bg-emerald-500'
          };
        case 'book_taken':
          return {
            label: t('history.actionBookTaken', 'Book Taken'),
            icon: BookOpen,
            badgeClass: 'bg-[#337ab7]/15 text-[#337ab7] border-[#337ab7]/30',
            dotClass: 'bg-[#337ab7]'
          };
        case 'book_returned':
          return {
            label: t('history.actionBookReturned', 'Book Returned'),
            icon: RotateCcw,
            badgeClass: 'bg-[#3b9c88]/15 text-[#3b9c88] border-[#3b9c88]/30',
            dotClass: 'bg-[#3b9c88]'
          };
        case 'commented':
          return {
            label: t('history.actionCommented', 'Commented'),
            icon: MessageSquare,
            badgeClass: 'bg-purple-500/15 text-purple-500 border-purple-500/30',
            dotClass: 'bg-purple-500'
          };
        case 'book_requested':
          return {
            label: t('history.actionBookRequested', 'Borrow Requested'),
            icon: Clock,
            badgeClass: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
            dotClass: 'bg-amber-500'
          };
        case 'book_request_cancelled':
          return {
            label: t('history.actionRequestCancelled', 'Request Cancelled'),
            icon: XCircle,
            badgeClass: 'bg-slate-500/15 text-[var(--text-secondary)] border-[var(--border-color)]',
            dotClass: 'bg-slate-400'
          };
        case 'role_changed':
          return {
            label: t('history.actionRoleChanged', 'Role Changed'),
            icon: Shield,
            badgeClass: 'bg-rose-500/15 text-rose-500 border-rose-500/30',
            dotClass: 'bg-rose-500'
          };
        case 'profile_updated':
        default:
          return {
            label: t('history.actionProfileUpdated', 'Profile Updated'),
            icon: UserCheck,
            badgeClass: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
            dotClass: 'bg-indigo-500'
          };
      }
    },
    [t]
  );

  // ================= TAB 1: FILTERED & SORTED LOANS (SPREADSHEET) =================
  const filteredSortedLoans = useMemo(() => {
    let list = [...loans];

    if (loanStatusFilter !== 'all') {
      if (loanStatusFilter === 'active') {
        list = list.filter((l) => l.effectiveStatus === 'taken' || l.effectiveStatus === 'overdue');
      } else {
        list = list.filter((l) => l.effectiveStatus === loanStatusFilter);
      }
    }

    if (loanClassFilter !== 'all') {
      if (loanClassFilter === '__none__') {
        list = list.filter((l) => !String(l.studentClass || '').trim());
      } else {
        list = list.filter(
          (l) => String(l.studentClass || '').trim().toLowerCase() === loanClassFilter.toLowerCase()
        );
      }
    }

    if (loanAccountTypeFilter === 'account') {
      list = list.filter((l) => l.hasAccount !== false);
    } else if (loanAccountTypeFilter === 'guest') {
      list = list.filter((l) => l.hasAccount === false);
    }

    if (loanDateFrom) {
      const fromD = new Date(loanDateFrom);
      fromD.setHours(0, 0, 0, 0);
      list = list.filter((l) => l.takenAt && new Date(l.takenAt) >= fromD);
    }
    if (loanDateTo) {
      const toD = new Date(loanDateTo);
      toD.setHours(23, 59, 59, 999);
      list = list.filter((l) => l.takenAt && new Date(l.takenAt) <= toD);
    }

    if (loanSearch.trim()) {
      list = list.filter((l) => {
        const text = [
          l.bookName,
          l.bookAuthor,
          l.bookBid,
          `SUX ${l.suxNumber}`,
          l.studentFullName,
          l.studentClass,
          l.studentEmail,
          l.studentId,
          l.issuedByName,
          l.returnedByName,
          l.takenDateLabel,
          l.effectiveStatus
        ].join(' ');
        return matchesDualScript(text, loanSearch);
      });
    }

    const dir = loanSortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      let cmp;
      switch (loanSortBy) {
        case 'bookName':
          cmp = compareText(a.bookName, b.bookName);
          break;
        case 'bookAuthor':
          cmp = compareText(a.bookAuthor, b.bookAuthor);
          break;
        case 'bookBid':
          cmp = compareText(a.bookBid, b.bookBid);
          break;
        case 'studentFullName':
          cmp = compareText(a.studentFullName, b.studentFullName);
          break;
        case 'studentClass':
          cmp = compareClassesNatural(a.studentClass, b.studentClass);
          if (cmp === 0) cmp = compareText(a.studentFullName, b.studentFullName);
          break;
        case 'status':
          cmp = compareText(a.effectiveStatus, b.effectiveStatus);
          break;
        case 'dueDate':
          cmp = (a.dueDate ? new Date(a.dueDate).getTime() : 0) - (b.dueDate ? new Date(b.dueDate).getTime() : 0);
          break;
        case 'returnedAt':
          cmp = (a.returnedAt ? new Date(a.returnedAt).getTime() : 0) - (b.returnedAt ? new Date(b.returnedAt).getTime() : 0);
          break;
        case 'issuedByName':
          cmp = compareText(a.issuedByName, b.issuedByName);
          break;
        case 'takenAt':
        default:
          cmp = (a.takenAt ? new Date(a.takenAt).getTime() : 0) - (b.takenAt ? new Date(b.takenAt).getTime() : 0);
          break;
      }
      if (cmp === 0) {
        return (b.takenAt ? new Date(b.takenAt).getTime() : 0) - (a.takenAt ? new Date(a.takenAt).getTime() : 0);
      }
      return cmp * dir;
    });

    return list;
  }, [
    loans,
    loanStatusFilter,
    loanClassFilter,
    loanAccountTypeFilter,
    loanDateFrom,
    loanDateTo,
    loanSearch,
    loanSortBy,
    loanSortDir
  ]);

  const loanTotalPages =
    loanPageSize === 'all' ? 1 : Math.max(1, Math.ceil(filteredSortedLoans.length / loanPageSize));
  const safeLoanPage = Math.min(loanPage, loanTotalPages);
  const pagedLoans = useMemo(() => {
    if (loanPageSize === 'all') return filteredSortedLoans;
    const start = (safeLoanPage - 1) * loanPageSize;
    return filteredSortedLoans.slice(start, start + loanPageSize);
  }, [filteredSortedLoans, safeLoanPage, loanPageSize]);

  const handleToggleLoanSort = (col) => {
    if (loanSortBy === col) {
      setLoanSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setLoanSortBy(col);
      setLoanSortDir(col === 'takenAt' || col === 'returnedAt' || col === 'dueDate' ? 'desc' : 'asc');
    }
  };

  // ================= TAB 2: FILTERED, SORTED & CLASS-GROUPED ACCOUNTS =================
  const filteredSortedAccounts = useMemo(() => {
    let list = [...accounts];

    if (accountClassFilter !== 'all') {
      if (accountClassFilter === '__none__') {
        list = list.filter((a) => !String(a.studentClass || '').trim());
      } else {
        list = list.filter(
          (a) => String(a.studentClass || '').trim().toLowerCase() === accountClassFilter.toLowerCase()
        );
      }
    }

    if (accountRoleFilter !== 'all') {
      list = list.filter((a) => a.role === accountRoleFilter);
    }

    if (accountSearch.trim()) {
      list = list.filter((a) => {
        const text = `${a.fullName} ${a.email} ${a.studentClass} ${a.role} ${a.accountId}`;
        return matchesDualScript(text, accountSearch);
      });
    }

    const dir = accountSortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      let cmp;
      switch (accountSortBy) {
        case 'class':
          cmp = compareClassesNatural(a.studentClass, b.studentClass);
          if (cmp === 0) cmp = compareText(a.fullName, b.fullName);
          break;
        case 'name':
          cmp = compareText(a.fullName, b.fullName);
          break;
        case 'totalActions':
          cmp = (a.totalActions || 0) - (b.totalActions || 0);
          break;
        case 'booksTaken':
          cmp = (a.booksTakenCount || 0) - (b.booksTakenCount || 0);
          break;
        case 'comments':
          cmp = (a.commentsCount || 0) - (b.commentsCount || 0);
          break;
        case 'createdAt':
          cmp = (a.createdAt ? new Date(a.createdAt).getTime() : 0) - (b.createdAt ? new Date(b.createdAt).getTime() : 0);
          break;
        case 'lastActionAt':
          cmp = (a.lastActionAt ? new Date(a.lastActionAt).getTime() : 0) - (b.lastActionAt ? new Date(b.lastActionAt).getTime() : 0);
          break;
        default:
          cmp = compareClassesNatural(a.studentClass, b.studentClass);
          break;
      }
      if (cmp === 0) cmp = compareText(a.fullName, b.fullName);
      return cmp * dir;
    });

    return list;
  }, [accounts, accountClassFilter, accountRoleFilter, accountSearch, accountSortBy, accountSortDir]);

  // Grouped accounts by class for easy class-based browsing
  const groupedAccountsByClass = useMemo(() => {
    const groups = new Map();
    filteredSortedAccounts.forEach((acc) => {
      const key = String(acc.studentClass || '').trim() || '__none__';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(acc);
    });
    const keys = Array.from(groups.keys()).sort((a, b) => {
      if (a === '__none__') return 1;
      if (b === '__none__') return -1;
      const cmp = compareClassesNatural(a, b);
      return accountSortBy === 'class' && accountSortDir === 'desc' ? -cmp : cmp;
    });
    return keys.map((key) => ({
      classKey: key,
      classLabel: key === '__none__' ? t('history.noClass', 'No Class / External') : `Class ${key}`,
      members: groups.get(key)
    }));
  }, [filteredSortedAccounts, accountSortBy, accountSortDir, t]);

  // Filtered & sorted actions for the chosen account
  const selectedAccountActions = useMemo(() => {
    const list = [...(selectedAccountData?.actions || [])];
    const filtered =
      accountActionFilter === 'all'
        ? list
        : list.filter((a) => a.actionType === accountActionFilter);
    filtered.sort((a, b) => {
      const ta = a.occurredAt ? new Date(a.occurredAt).getTime() : 0;
      const tb = b.occurredAt ? new Date(b.occurredAt).getTime() : 0;
      return accountActionSortDir === 'asc' ? ta - tb : tb - ta;
    });
    return filtered;
  }, [selectedAccountData, accountActionFilter, accountActionSortDir]);

  // ================= TAB 3: FILTERED & SORTED GLOBAL ACTIONS =================
  const filteredSortedGlobalActions = useMemo(() => {
    let list = [...globalActions];

    if (actionClassFilter !== 'all') {
      if (actionClassFilter === '__none__') {
        list = list.filter((a) => !String(a.studentClass || '').trim());
      } else {
        list = list.filter(
          (a) => String(a.studentClass || '').trim().toLowerCase() === actionClassFilter.toLowerCase()
        );
      }
    }

    if (actionTypeFilter !== 'all') {
      list = list.filter((a) => a.actionType === actionTypeFilter);
    }

    if (actionDateFrom) {
      const fromD = new Date(actionDateFrom);
      fromD.setHours(0, 0, 0, 0);
      list = list.filter((a) => a.occurredAt && new Date(a.occurredAt) >= fromD);
    }
    if (actionDateTo) {
      const toD = new Date(actionDateTo);
      toD.setHours(23, 59, 59, 999);
      list = list.filter((a) => a.occurredAt && new Date(a.occurredAt) <= toD);
    }

    if (actionSearch.trim()) {
      list = list.filter((a) => {
        const text = [
          a.accountFullName,
          a.accountEmail,
          a.studentClass,
          a.actionType,
          a.summary,
          a.bookName,
          a.bookBid,
          a.comment,
          a.performedByName
        ].join(' ');
        return matchesDualScript(text, actionSearch);
      });
    }

    const dir = actionSortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      let cmp;
      switch (actionSortBy) {
        case 'studentClass':
          cmp = compareClassesNatural(a.studentClass, b.studentClass);
          if (cmp === 0) cmp = compareText(a.accountFullName, b.accountFullName);
          break;
        case 'accountFullName':
          cmp = compareText(a.accountFullName, b.accountFullName);
          break;
        case 'actionType':
          cmp = compareText(a.actionType, b.actionType);
          break;
        case 'bookName':
          cmp = compareText(a.bookName, b.bookName);
          break;
        case 'occurredAt':
        default:
          cmp = (a.occurredAt ? new Date(a.occurredAt).getTime() : 0) - (b.occurredAt ? new Date(b.occurredAt).getTime() : 0);
          break;
      }
      if (cmp === 0) {
        return (b.occurredAt ? new Date(b.occurredAt).getTime() : 0) - (a.occurredAt ? new Date(a.occurredAt).getTime() : 0);
      }
      return cmp * dir;
    });

    return list;
  }, [
    globalActions,
    actionClassFilter,
    actionTypeFilter,
    actionDateFrom,
    actionDateTo,
    actionSearch,
    actionSortBy,
    actionSortDir
  ]);

  const actionTotalPages =
    actionPageSize === 'all'
      ? 1
      : Math.max(1, Math.ceil(filteredSortedGlobalActions.length / actionPageSize));
  const safeActionPage = Math.min(actionPage, actionTotalPages);
  const pagedGlobalActions = useMemo(() => {
    if (actionPageSize === 'all') return filteredSortedGlobalActions;
    const start = (safeActionPage - 1) * actionPageSize;
    return filteredSortedGlobalActions.slice(start, start + actionPageSize);
  }, [filteredSortedGlobalActions, safeActionPage, actionPageSize]);

  const handleToggleActionSort = (col) => {
    if (actionSortBy === col) {
      setActionSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setActionSortBy(col);
      setActionSortDir(col === 'occurredAt' ? 'desc' : 'asc');
    }
  };

  // CSV Exporters
  const handleExportLoansCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      '#',
      'Date Taken',
      'Status',
      'Book Title',
      'Author',
      'SUX',
      'Barcode (BID)',
      'Student / Borrower',
      'Account Type',
      'Class',
      'Student Email',
      'Due Date',
      'Returned Date',
      'Issued By',
      'Returned By'
    ];
    const rows = filteredSortedLoans.map((l, idx) => [
      idx + 1,
      formatDateTime(l.takenAt),
      (l.effectiveStatus || l.status || 'taken').toUpperCase(),
      l.bookName || '',
      l.bookAuthor || '',
      l.suxNumber || '1',
      l.bookBid || '',
      l.studentFullName || '',
      l.hasAccount === false ? 'No Account' : 'Registered',
      l.studentClass || '',
      l.studentEmail || '',
      formatDateOnly(l.dueDate),
      l.returnedAt ? formatDateTime(l.returnedAt) : l.effectiveStatus === 'returned' ? 'Returned' : '',
      l.issuedByName || '',
      l.returnedByName || ''
    ]);
    downloadCsv(`ps-library-taken-books-${today}.csv`, headers, rows);
  };

  const handleExportAccountActionsCsv = () => {
    if (!selectedAccountData?.account) return;
    const acc = selectedAccountData.account;
    const slug = (acc.fullName || 'account').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      '#',
      'Date & Time',
      'Account',
      'Class',
      'Action Type',
      'Summary',
      'Book Title',
      'Barcode (BID)',
      'Rating',
      'Comment',
      'Staff / Initiator'
    ];
    const rows = selectedAccountActions.map((a, idx) => [
      idx + 1,
      formatDateTime(a.occurredAt),
      acc.fullName || '',
      acc.studentClass || '',
      getActionMeta(a.actionType).label,
      a.summary || '',
      a.bookName || '',
      a.bookBid || '',
      a.rating ? `${a.rating}/5` : '',
      a.comment || '',
      a.performedByName || ''
    ]);
    downloadCsv(`ps-library-account-${slug}-${today}.csv`, headers, rows);
  };

  const handleExportGlobalActionsCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      '#',
      'Date & Time',
      'Class',
      'Account',
      'Email',
      'Action Type',
      'Summary',
      'Book Title',
      'Barcode (BID)',
      'Rating',
      'Comment',
      'Staff / Initiator'
    ];
    const rows = filteredSortedGlobalActions.map((a, idx) => [
      idx + 1,
      formatDateTime(a.occurredAt),
      a.studentClass || '',
      a.accountFullName || '',
      a.accountEmail || '',
      getActionMeta(a.actionType).label,
      a.summary || '',
      a.bookName || '',
      a.bookBid || '',
      a.rating ? `${a.rating}/5` : '',
      a.comment || '',
      a.performedByName || ''
    ]);
    downloadCsv(`ps-library-all-actions-${today}.csv`, headers, rows);
  };

  // Sort icon renderer for spreadsheet column headers
  const renderSortIcon = (activeCol, currentCol, dir) => {
    if (activeCol !== currentCol) {
      return <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />;
    }
    return dir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
    );
  };

  const renderLoanStatusBadge = (st) => {
    if (st === 'returned') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          {t('history.statusReturned', 'Returned')}
        </span>
      );
    }
    if (st === 'overdue') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
          {t('history.statusOverdue', 'Overdue')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
        {t('history.statusTaken', 'Taken')}
      </span>
    );
  };

  const renderRoleBadge = (role) => {
    const map = {
      superadmin: 'bg-purple-500/15 text-purple-500 border-purple-500/30',
      librarian: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
      admin: 'bg-[#337ab7]/15 text-[#337ab7] border-[#337ab7]/30',
      subadmin: 'bg-[#3b9c88]/15 text-[#3b9c88] border-[#3b9c88]/30',
      guest: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
      reader: 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)]'
    };
    const labelMap = {
      superadmin: 'Super Admin',
      librarian: 'Librarian',
      admin: 'Admin',
      subadmin: 'Subadmin',
      guest: 'No Account',
      reader: 'Reader'
    };
    return (
      <span
        className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border whitespace-nowrap ${
          map[role] || map.reader
        }`}
      >
        {labelMap[role] || role || 'Reader'}
      </span>
    );
  };

  // Loading auth state
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center pt-16">
          <div className="w-8 h-8 border-2 border-[var(--accent-primary)]/20 border-t-[var(--accent-primary)] rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  // Strict Frontend Access Guard: ONLY Librarian & Super Admin
  if (!isAuthenticated || !canAccessHistoryDatabase) {
    return (
      <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col justify-between font-[Inter]">
        <Navbar />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center pt-24">
          <div className="w-16 h-16 rounded-md bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-500 mb-4">
            <Lock className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold uppercase tracking-tight text-[var(--text-primary)] mb-2">
            {t('history.restrictedTitle', 'Restricted History Database')}
          </h2>
          <p className="text-[var(--text-secondary)] text-xs max-w-md mb-6 leading-relaxed">
            {t(
              'history.restrictedDesc',
              'Access to the History Database is strictly limited to Librarians and Super Admins.'
            )}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="cw-btn px-5 py-2.5 text-xs font-semibold"
            >
              Return Home
            </button>
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="bg-[#337ab7] hover:bg-[#286090] text-white font-semibold text-xs uppercase tracking-wider px-6 py-2.5 rounded-md border border-[#2e6da4] transition-colors cursor-pointer"
              >
                Staff Sign In
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] font-[Inter] antialiased pb-16 transition-colors duration-200">
      <Navbar />

      <div className="max-w-[1520px] mx-auto pt-20 px-4 sm:px-6 lg:px-8 space-y-5">
        {/* TOP HEADER BANNER */}
        <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-md bg-[var(--accent-teal-subtle)] border border-[var(--accent-teal)]/30 flex items-center justify-center text-[var(--accent-teal)] shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {t('history.title', 'History Database')}
                </h1>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                  {reader?.role === 'superadmin' ? 'Super Admin Access' : 'Librarian Access'}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {t(
                  'history.subtitle',
                  'Permanent archive of every book taken, returned, and all account actions across classes.'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => navigate('/admin?tab=taken-books')}
              className="cw-btn text-xs font-semibold"
            >
              <BookOpen className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>Active Loans (Admin)</span>
            </button>
            <button
              type="button"
              onClick={handleSyncDatabase}
              disabled={syncing || loading}
              className="cw-btn text-xs font-semibold"
              title="Backfill any historical records from Books & Readers into permanent History Database"
            >
              <Layers className={`w-3.5 h-3.5 text-[var(--accent-teal)] ${syncing ? 'animate-pulse' : ''}`} />
              <span>{syncing ? 'Syncing...' : t('history.syncBtn', 'Sync Records')}</span>
            </button>
            <button
              type="button"
              onClick={fetchHistoryData}
              disabled={loading}
              className="bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white font-semibold text-xs px-3.5 py-2 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('history.refreshBtn', 'Refresh')}</span>
            </button>
          </div>
        </div>

        {/* STATUS / ERROR BANNERS */}
        {notice.text && (
          <div
            className={`p-3.5 rounded-md border text-xs font-semibold flex items-center justify-between gap-3 ${
              notice.type === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
                : 'bg-rose-500/15 border-rose-500/30 text-rose-500'
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice({ type: '', text: '' })}
              className="p-1 hover:opacity-75 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-4 rounded-md border bg-rose-500/10 border-rose-500/30 text-rose-500 text-xs font-semibold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={fetchHistoryData}
              className="px-3 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-500 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* KPI SUMMARY STRIP */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-md p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {t('history.totalLoans', 'Total Books Taken')}
            </p>
            <p className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-1">
              {overview.totalLoans}
            </p>
          </div>
          <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-md p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-500">
              {t('history.currentlyTaken', 'Currently Taken')}
            </p>
            <p className="text-2xl font-bold font-mono text-amber-500 mt-1">
              {overview.activeLoans}
            </p>
          </div>
          <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-md p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-500">
              {t('history.returned', 'Returned')}
            </p>
            <p className="text-2xl font-bold font-mono text-emerald-500 mt-1">
              {overview.returnedLoans}
            </p>
          </div>
          <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-md p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500">
              {t('history.overdue', 'Overdue')}
            </p>
            <p className="text-2xl font-bold font-mono text-rose-500 mt-1">
              {overview.overdueLoans}
            </p>
          </div>
          <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-md p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
              {t('history.totalAccounts', 'Accounts')}
            </p>
            <p className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-1">
              {overview.totalAccounts}
            </p>
          </div>
          <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-md p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-teal)]">
              {t('history.totalActions', 'Recorded Actions')}
            </p>
            <p className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-1">
              {overview.totalActions}
            </p>
          </div>
        </div>

        {/* PRIMARY TAB SWITCHER */}
        <div className="bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[var(--bg-secondary)] border-b border-[var(--border-color)]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSwitchTab('loans')}
                className={`px-3.5 py-2 rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'loans'
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>{t('history.tabLoansSpreadsheet', 'Taken Books Spreadsheet')}</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                    activeTab === 'loans'
                      ? 'bg-white/20 text-current'
                      : 'bg-[var(--bg-elevated)] border border-[var(--border-color)] text-[var(--text-secondary)]'
                  }`}
                >
                  {loans.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchTab('accounts')}
                className={`px-3.5 py-2 rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'accounts'
                    ? 'bg-[var(--accent-teal)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>{t('history.tabAccountsExplorer', 'Accounts & Class Actions')}</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                    activeTab === 'accounts'
                      ? 'bg-white/20 text-current'
                      : 'bg-[var(--bg-elevated)] border border-[var(--border-color)] text-[var(--text-secondary)]'
                  }`}
                >
                  {accounts.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchTab('actions')}
                className={`px-3.5 py-2 rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'actions'
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{t('history.tabAllActions', 'All Actions Log')}</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                    activeTab === 'actions'
                      ? 'bg-white/20 text-current'
                      : 'bg-[var(--bg-elevated)] border border-[var(--border-color)] text-[var(--text-secondary)]'
                  }`}
                >
                  {globalActions.length}
                </span>
              </button>
            </div>

            <div className="text-[11px] text-[var(--text-muted)] font-mono hidden xl:block">
              Classes tracked: <strong className="text-[var(--text-primary)]">{classes.length}</strong>
            </div>
          </div>

          {/* ========================================================================
              TAB 1: TAKEN BOOKS SPREADSHEET VIEW
              ======================================================================== */}
          {activeTab === 'loans' && (
            <div>
              {/* Spreadsheet Toolbar */}
              <div className="p-4 border-b border-[var(--border-color)] bg-[var(--bg-elevated)] space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Dual-script Search */}
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={loanSearch}
                      onChange={(e) => setLoanSearch(e.target.value)}
                      placeholder="Search book, author, SUX/ISBN, student, class, staff..."
                      className="cw-input w-full pl-9 pr-8 py-1.5 text-xs"
                    />
                    {loanSearch && (
                      <button
                        type="button"
                        onClick={() => setLoanSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Class Filter */}
                  <select
                    value={loanClassFilter}
                    onChange={(e) => setLoanClassFilter(e.target.value)}
                    className="cw-select py-1.5 text-xs font-medium min-w-[140px]"
                  >
                    <option value="all">{t('history.allClasses', 'All Classes')}</option>
                    {classes.map((cls) => (
                      <option key={cls} value={cls}>
                        Class {cls}
                      </option>
                    ))}
                    <option value="__none__">{t('history.noClass', 'No Class / External')}</option>
                  </select>

                  {/* Status Filter */}
                  <select
                    value={loanStatusFilter}
                    onChange={(e) => setLoanStatusFilter(e.target.value)}
                    className="cw-select py-1.5 text-xs font-medium min-w-[130px]"
                  >
                    <option value="all">{t('history.allStatuses', 'All Statuses')}</option>
                    <option value="active">Currently Out (Taken + Overdue)</option>
                    <option value="taken">{t('history.statusTaken', 'Taken (On Time)')}</option>
                    <option value="overdue">{t('history.statusOverdue', 'Overdue')}</option>
                    <option value="returned">{t('history.statusReturned', 'Returned')}</option>
                  </select>

                  {/* Account Type Filter */}
                  <select
                    value={loanAccountTypeFilter}
                    onChange={(e) => setLoanAccountTypeFilter(e.target.value)}
                    className="cw-select py-1.5 text-xs font-medium"
                  >
                    <option value="all">All Borrowers</option>
                    <option value="account">Registered Accounts</option>
                    <option value="guest">No Account (Guest)</option>
                  </select>

                  {/* Export CSV */}
                  <button
                    type="button"
                    onClick={handleExportLoansCsv}
                    disabled={filteredSortedLoans.length === 0}
                    className="bg-[#3b9c88] hover:bg-[#318473] text-white font-semibold text-xs px-3.5 py-1.5 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 ml-auto"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t('history.exportCsv', 'Export CSV')}</span>
                  </button>
                </div>

                {/* Second Row: Date range + Sort selector + Clear */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)] flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      Taken Date:
                    </span>
                    <input
                      type="date"
                      value={loanDateFrom}
                      onChange={(e) => setLoanDateFrom(e.target.value)}
                      className="cw-input py-1 px-2 text-xs font-mono"
                      title="From date"
                    />
                    <span className="text-[var(--text-muted)]">–</span>
                    <input
                      type="date"
                      value={loanDateTo}
                      onChange={(e) => setLoanDateTo(e.target.value)}
                      className="cw-input py-1 px-2 text-xs font-mono"
                      title="To date"
                    />

                    {(loanSearch ||
                      loanClassFilter !== 'all' ||
                      loanStatusFilter !== 'all' ||
                      loanAccountTypeFilter !== 'all' ||
                      loanDateFrom ||
                      loanDateTo) && (
                      <button
                        type="button"
                        onClick={() => {
                          setLoanSearch('');
                          setLoanClassFilter('all');
                          setLoanStatusFilter('all');
                          setLoanAccountTypeFilter('all');
                          setLoanDateFrom('');
                          setLoanDateTo('');
                        }}
                        className="text-[11px] font-semibold text-rose-500 hover:underline px-2 py-1 cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Sort Column:
                    </span>
                    <select
                      value={loanSortBy}
                      onChange={(e) => setLoanSortBy(e.target.value)}
                      className="cw-select py-1 text-xs font-medium"
                    >
                      <option value="takenAt">Date Taken</option>
                      <option value="studentClass">Class</option>
                      <option value="studentFullName">Student Name</option>
                      <option value="bookName">Book Title</option>
                      <option value="bookAuthor">Author</option>
                      <option value="bookBid">SUX / Barcode</option>
                      <option value="status">Status</option>
                      <option value="dueDate">Due Date</option>
                      <option value="returnedAt">Returned Date</option>
                      <option value="issuedByName">Issued By</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setLoanSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      className="cw-btn py-1 px-2.5 text-xs font-mono"
                      title="Toggle sort direction"
                    >
                      {loanSortDir === 'asc' ? 'ASC ↑' : 'DESC ↓'}
                    </button>
                  </div>
                </div>
              </div>

              {/* SPREADSHEET TABLE */}
              <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-table-header)] shadow-xs">
                    <tr className="border-b-2 border-[var(--border-strong)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)] select-none">
                      <th className="py-2.5 px-2.5 border-r border-[var(--border-color)] text-center w-10 font-mono">
                        #
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('takenAt')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Date Taken</span>
                          {renderSortIcon(loanSortBy, 'takenAt', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('status')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Status</span>
                          {renderSortIcon(loanSortBy, 'status', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('bookName')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] min-w-[200px]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Book Title</span>
                          {renderSortIcon(loanSortBy, 'bookName', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('bookAuthor')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] min-w-[140px]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Author</span>
                          {renderSortIcon(loanSortBy, 'bookAuthor', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('bookBid')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>SUX / Barcode</span>
                          {renderSortIcon(loanSortBy, 'bookBid', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('studentFullName')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] min-w-[170px]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Student / Borrower</span>
                          {renderSortIcon(loanSortBy, 'studentFullName', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('studentClass')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Class</span>
                          {renderSortIcon(loanSortBy, 'studentClass', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('dueDate')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Due Date</span>
                          {renderSortIcon(loanSortBy, 'dueDate', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('returnedAt')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Returned Date</span>
                          {renderSortIcon(loanSortBy, 'returnedAt', loanSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleLoanSort('issuedByName')}
                        className="py-2.5 px-3 cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Issued By</span>
                          {renderSortIcon(loanSortBy, 'issuedByName', loanSortDir)}
                        </div>
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-[var(--border-color)]">
                    {loading ? (
                      <tr>
                        <td colSpan={11} className="py-16 text-center text-[var(--text-secondary)]">
                          <div className="inline-flex flex-col items-center gap-2">
                            <div className="w-6 h-6 border-2 border-[var(--accent-primary)]/20 border-t-[var(--accent-primary)] rounded-full animate-spin" />
                            <span>Loading Taken Books Spreadsheet...</span>
                          </div>
                        </td>
                      </tr>
                    ) : pagedLoans.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-16 text-center text-[var(--text-secondary)]">
                          No recorded book loans match the current filters.
                        </td>
                      </tr>
                    ) : (
                      pagedLoans.map((loan, idx) => {
                        const rowNumber =
                          loanPageSize === 'all' ? idx + 1 : (safeLoanPage - 1) * loanPageSize + idx + 1;
                        return (
                          <tr
                            key={loan._id || `${loan.bookBid}-${idx}`}
                            className={`hover:bg-[var(--bg-table-row-hover)] transition-colors ${
                              idx % 2 === 1 ? 'bg-[var(--bg-secondary)]/45' : 'bg-[var(--bg-elevated)]'
                            }`}
                          >
                            {/* Row Number */}
                            <td className="py-2 px-2.5 border-r border-[var(--border-color)] text-center font-mono text-[11px] text-[var(--text-muted)] bg-[var(--bg-secondary)]/60">
                              {rowNumber}
                            </td>

                            {/* Date Taken */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)] font-mono text-[11px] text-[var(--text-primary)] whitespace-nowrap">
                              {formatDateTime(loan.takenAt)}
                            </td>

                            {/* Status */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)] whitespace-nowrap">
                              {renderLoanStatusBadge(loan.effectiveStatus)}
                            </td>

                            {/* Book Title */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)] max-w-[260px]">
                              <button
                                type="button"
                                onClick={() => navigate(`/book/${encodeURIComponent(loan.bookBid || loan.bookMongoId)}`)}
                                className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline text-left truncate block w-full cursor-pointer"
                                title={loan.bookName}
                              >
                                {loan.bookName}
                              </button>
                            </td>

                            {/* Author */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)] text-[var(--text-secondary)] max-w-[180px] truncate">
                              {loan.bookAuthor || '—'}
                            </td>

                            {/* SUX / Barcode */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)] font-mono whitespace-nowrap">
                              <span className="px-1.5 py-0.5 rounded bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] font-bold text-[10px] mr-1.5">
                                SUX #{loan.suxNumber || '1'}
                              </span>
                              <span className="text-[11px] text-[var(--text-secondary)]">
                                {loan.bookBid}
                              </span>
                            </td>

                            {/* Student / Borrower */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)]">
                              <div className="flex items-center gap-1.5">
                                {loan.studentId ? (
                                  <button
                                    type="button"
                                    onClick={() => handleInspectAccount(loan.studentId)}
                                    className="font-semibold text-[var(--accent-primary)] hover:underline text-left cursor-pointer truncate max-w-[180px]"
                                    title="Click to inspect all actions for this account"
                                  >
                                    {loan.studentFullName}
                                  </button>
                                ) : (
                                  <span className="font-semibold text-[var(--text-primary)]">
                                    {loan.studentFullName}
                                  </span>
                                )}
                                {loan.hasAccount === false && (
                                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 border border-amber-500/30 shrink-0">
                                    No Acct
                                  </span>
                                )}
                              </div>
                              {loan.studentEmail && (
                                <div className="text-[10px] text-[var(--text-muted)] truncate max-w-[200px]">
                                  {loan.studentEmail}
                                </div>
                              )}
                            </td>

                            {/* Class */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)] whitespace-nowrap">
                              {loan.studentClass ? (
                                <span className="px-2 py-0.5 rounded font-mono font-bold text-[11px] bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] border border-[var(--accent-teal)]/30">
                                  {loan.studentClass}
                                </span>
                              ) : (
                                <span className="text-[var(--text-muted)]">—</span>
                              )}
                            </td>

                            {/* Due Date */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)] font-mono text-[11px] whitespace-nowrap text-[var(--text-secondary)]">
                              {formatDateOnly(loan.dueDate)}
                            </td>

                            {/* Returned Date */}
                            <td className="py-2 px-3 border-r border-[var(--border-color)] font-mono text-[11px] whitespace-nowrap">
                              {loan.returnedAt ? (
                                <div>
                                  <div className="text-emerald-500 font-semibold">
                                    {formatDateTime(loan.returnedAt)}
                                  </div>
                                  {loan.returnedByName && (
                                    <div className="text-[10px] font-sans text-[var(--text-muted)]">
                                      by {loan.returnedByName}
                                    </div>
                                  )}
                                </div>
                              ) : loan.effectiveStatus === 'returned' ? (
                                <span className="text-emerald-500 font-sans text-[11px]">Returned</span>
                              ) : (
                                <span className="text-[var(--text-muted)]">—</span>
                              )}
                            </td>

                            {/* Issued By */}
                            <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                              {loan.issuedByName || '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Spreadsheet Pagination Footer */}
              <div className="px-4 py-3 bg-[var(--bg-secondary)] border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 text-[var(--text-secondary)]">
                  <span>
                    Showing{' '}
                    <strong className="text-[var(--text-primary)] font-mono">
                      {filteredSortedLoans.length === 0
                        ? 0
                        : loanPageSize === 'all'
                        ? 1
                        : (safeLoanPage - 1) * loanPageSize + 1}
                    </strong>
                    –
                    <strong className="text-[var(--text-primary)] font-mono">
                      {loanPageSize === 'all'
                        ? filteredSortedLoans.length
                        : Math.min(safeLoanPage * loanPageSize, filteredSortedLoans.length)}
                    </strong>{' '}
                    of{' '}
                    <strong className="text-[var(--text-primary)] font-mono">
                      {filteredSortedLoans.length}
                    </strong>{' '}
                    records
                  </span>

                  <select
                    value={loanPageSize}
                    onChange={(e) => {
                      setLoanPageSize(e.target.value === 'all' ? 'all' : Number(e.target.value));
                      setLoanPage(1);
                    }}
                    className="cw-select py-1 px-2 text-xs font-mono"
                  >
                    <option value={25}>25 rows</option>
                    <option value={50}>50 rows</option>
                    <option value={100}>100 rows</option>
                    <option value="all">Show All</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeLoanPage <= 1}
                    onClick={() => setLoanPage(Math.max(1, safeLoanPage - 1))}
                    className="cw-btn py-1 px-2.5 text-xs"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <span className="px-2 font-mono text-[11px] text-[var(--text-secondary)]">
                    {safeLoanPage} / {loanTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeLoanPage >= loanTotalPages}
                    onClick={() => setLoanPage(Math.min(loanTotalPages, safeLoanPage + 1))}
                    className="cw-btn py-1 px-2.5 text-xs"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================
              TAB 2: ACCOUNTS & CLASS ACTIONS EXPLORER (CHOOSE ONE ACCOUNT -> ALL ACTIONS)
              ======================================================================== */}
          {activeTab === 'accounts' && (
            <div>
              {/* Filter & Class Sort Bar */}
              <div className="p-4 border-b border-[var(--border-color)] bg-[var(--bg-elevated)] flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={accountSearch}
                    onChange={(e) => setAccountSearch(e.target.value)}
                    placeholder="Find account by name, email, class, or ID..."
                    className="cw-input w-full pl-9 pr-8 py-1.5 text-xs"
                  />
                  {accountSearch && (
                    <button
                      type="button"
                      onClick={() => setAccountSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Class Filter */}
                <select
                  value={accountClassFilter}
                  onChange={(e) => setAccountClassFilter(e.target.value)}
                  className="cw-select py-1.5 text-xs font-medium min-w-[140px]"
                >
                  <option value="all">{t('history.allClasses', 'All Classes')}</option>
                  {classes.map((cls) => (
                    <option key={cls} value={cls}>
                      Class {cls}
                    </option>
                  ))}
                  <option value="__none__">{t('history.noClass', 'No Class / External')}</option>
                </select>

                {/* Role Filter */}
                <select
                  value={accountRoleFilter}
                  onChange={(e) => setAccountRoleFilter(e.target.value)}
                  className="cw-select py-1.5 text-xs font-medium"
                >
                  <option value="all">All Roles</option>
                  <option value="reader">Readers / Students</option>
                  <option value="guest">No Account (Guest)</option>
                  <option value="subadmin">Subadmin</option>
                  <option value="admin">Admin</option>
                  <option value="librarian">Librarian</option>
                  <option value="superadmin">Super Admin</option>
                </select>

                {/* Sort Accounts */}
                <div className="flex items-center gap-1.5">
                  <select
                    value={accountSortBy}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAccountSortBy(val);
                      setAccountSortDir(
                        ['totalActions', 'booksTaken', 'comments', 'createdAt', 'lastActionAt'].includes(val)
                          ? 'desc'
                          : 'asc'
                      );
                    }}
                    className="cw-select py-1.5 text-xs font-medium"
                  >
                    <option value="class">Sort: By Class</option>
                    <option value="name">Sort: By Name</option>
                    <option value="totalActions">Sort: Total Actions</option>
                    <option value="booksTaken">Sort: Books Taken</option>
                    <option value="comments">Sort: Comments</option>
                    <option value="createdAt">Sort: Account Created</option>
                    <option value="lastActionAt">Sort: Recent Activity</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setAccountSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                    className="cw-btn py-1.5 px-2.5 text-xs font-mono"
                    title="Reverse sort direction"
                  >
                    {accountSortDir === 'asc' ? 'A→Z' : 'Z→A'}
                  </button>
                </div>

                {/* Group By Class Toggle */}
                <button
                  type="button"
                  onClick={() => setGroupByClass((g) => !g)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    groupByClass
                      ? 'bg-[var(--accent-teal)] text-white border-[var(--accent-teal)]'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <ListFilter className="w-3.5 h-3.5" />
                  <span>{t('history.groupByClass', 'Group by Class')}</span>
                </button>
              </div>

              {/* Master-Detail Split Layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[640px]">
                {/* LEFT COLUMN: ACCOUNTS DIRECTORY (SORTABLE / GROUPABLE BY CLASS) */}
                <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--border-color)] bg-[var(--bg-sidebar)] flex flex-col max-h-[720px]">
                  <div className="px-4 py-2.5 border-b border-[var(--border-color)] flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    <span>Choose Account ({filteredSortedAccounts.length})</span>
                    <span className="font-mono text-[10px] text-[var(--accent-teal)]">
                      {groupByClass ? `${groupedAccountsByClass.length} groups` : 'Flat list'}
                    </span>
                  </div>

                  <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-color)]">
                    {loading ? (
                      <div className="py-16 text-center text-xs text-[var(--text-secondary)]">
                        Loading accounts...
                      </div>
                    ) : filteredSortedAccounts.length === 0 ? (
                      <div className="py-16 px-4 text-center text-xs text-[var(--text-secondary)]">
                        No accounts match your search or class filter.
                      </div>
                    ) : groupByClass ? (
                      groupedAccountsByClass.map((group) => (
                        <div key={group.classKey}>
                          <div className="sticky top-0 z-10 px-4 py-1.5 bg-[var(--bg-table-header)] border-b border-[var(--border-color)] flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-teal)]">
                              {group.classLabel}
                            </span>
                            <span className="text-[10px] font-mono text-[var(--text-muted)]">
                              {group.members.length}
                            </span>
                          </div>
                          <div className="divide-y divide-[var(--border-color)]/60">
                            {group.members.map((acc) => {
                              const isSelected = selectedAccountId === acc.accountId;
                              return (
                                <button
                                  key={acc.accountId}
                                  type="button"
                                  onClick={() => {
                                    setSelectedAccountId(acc.accountId);
                                    setAccountActionFilter('all');
                                  }}
                                  className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-[var(--accent-primary-subtle)] border-l-4 border-l-[var(--accent-primary)]'
                                      : 'hover:bg-[var(--bg-hover)] border-l-4 border-l-transparent'
                                  }`}
                                >
                                  <img
                                    src={
                                      acc.avatar ||
                                      `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                                        acc.fullName || 'U'
                                      )}`
                                    }
                                    alt={acc.fullName}
                                    className="w-8 h-8 rounded object-cover border border-[var(--border-color)] shrink-0 mt-0.5"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                        {acc.fullName}
                                      </p>
                                      {renderRoleBadge(acc.role)}
                                    </div>
                                    <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                                      {acc.email || (acc.hasAccount === false ? 'Guest Borrower' : acc.accountId)}
                                    </p>
                                    <div className="flex items-center gap-2 mt-1.5 text-[10px] font-mono text-[var(--text-secondary)]">
                                      <span title="Books Taken" className="text-[var(--accent-primary)] font-semibold">
                                        Taken: {acc.booksTakenCount}
                                      </span>
                                      <span>•</span>
                                      <span title="Comments" className="text-purple-500 font-semibold">
                                        Comments: {acc.commentsCount}
                                      </span>
                                      <span>•</span>
                                      <span title="Total Actions">
                                        Total: {acc.totalActions}
                                      </span>
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))
                    ) : (
                      filteredSortedAccounts.map((acc) => {
                        const isSelected = selectedAccountId === acc.accountId;
                        return (
                          <button
                            key={acc.accountId}
                            type="button"
                            onClick={() => {
                              setSelectedAccountId(acc.accountId);
                              setAccountActionFilter('all');
                            }}
                            className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[var(--accent-primary-subtle)] border-l-4 border-l-[var(--accent-primary)]'
                                : 'hover:bg-[var(--bg-hover)] border-l-4 border-l-transparent'
                            }`}
                          >
                            <img
                              src={
                                acc.avatar ||
                                `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                                  acc.fullName || 'U'
                                )}`
                              }
                              alt={acc.fullName}
                              className="w-8 h-8 rounded object-cover border border-[var(--border-color)] shrink-0 mt-0.5"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                  {acc.fullName}
                                </p>
                                {acc.studentClass ? (
                                  <span className="px-1.5 py-0.5 rounded font-mono font-bold text-[10px] bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] shrink-0">
                                    {acc.studentClass}
                                  </span>
                                ) : (
                                  renderRoleBadge(acc.role)
                                )}
                              </div>
                              <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                                {acc.email || (acc.hasAccount === false ? 'Guest Borrower' : acc.accountId)}
                              </p>
                              <div className="flex items-center gap-2 mt-1.5 text-[10px] font-mono text-[var(--text-secondary)]">
                                <span className="text-[var(--accent-primary)] font-semibold">
                                  Taken: {acc.booksTakenCount}
                                </span>
                                <span>•</span>
                                <span className="text-purple-500 font-semibold">
                                  Comments: {acc.commentsCount}
                                </span>
                                <span>•</span>
                                <span>Total: {acc.totalActions}</span>
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* RIGHT COLUMN: SELECTED ACCOUNT COMPLETE ACTION TIMELINE / SPREADSHEET */}
                <div className="lg:col-span-8 bg-[var(--bg-elevated)] flex flex-col max-h-[720px]">
                  {!selectedAccountId ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-[var(--text-secondary)]">
                      <Users className="w-10 h-10 text-[var(--text-muted)] mb-3 opacity-60" />
                      <p className="text-sm font-bold text-[var(--text-primary)]">
                        {t('history.selectAccountPrompt', 'Select an account to inspect its complete action history')}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-sm">
                        Filter or sort accounts by class on the left and click any account to see when the account was created, every book taken or returned, and all comments.
                      </p>
                    </div>
                  ) : loadingAccountDetail ? (
                    <div className="flex-1 flex items-center justify-center p-12 text-xs text-[var(--text-secondary)]">
                      <div className="inline-flex flex-col items-center gap-2">
                        <div className="w-6 h-6 border-2 border-[var(--accent-teal)]/20 border-t-[var(--accent-teal)] rounded-full animate-spin" />
                        <span>Loading account action history...</span>
                      </div>
                    </div>
                  ) : !selectedAccountData?.account ? (
                    <div className="flex-1 flex items-center justify-center p-12 text-xs text-[var(--text-secondary)]">
                      Unable to load details for this account.
                    </div>
                  ) : (
                    <>
                      {/* Selected Account Profile Header */}
                      <div className="p-4 sm:p-5 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]/50 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <img
                              src={
                                selectedAccountData.account.avatar ||
                                `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                                  selectedAccountData.account.fullName || 'U'
                                )}`
                              }
                              alt={selectedAccountData.account.fullName}
                              className="w-12 h-12 rounded-md object-cover border border-[var(--border-color)] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-base font-bold text-[var(--text-primary)] truncate">
                                  {selectedAccountData.account.fullName}
                                </h3>
                                {renderRoleBadge(selectedAccountData.account.role)}
                                {selectedAccountData.account.studentClass && (
                                  <span className="px-2 py-0.5 rounded font-mono font-bold text-[11px] bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] border border-[var(--accent-teal)]/30">
                                    Class {selectedAccountData.account.studentClass}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-secondary)] mt-1">
                                {selectedAccountData.account.email && (
                                  <span>{selectedAccountData.account.email}</span>
                                )}
                                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                  ID: #{String(selectedAccountData.account.accountId).slice(-8).toUpperCase()}
                                </span>
                                {selectedAccountData.account.createdAt && (
                                  <span>
                                    Created: <strong>{formatDateOnly(selectedAccountData.account.createdAt)}</strong>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* View Mode & CSV Export */}
                          <div className="flex items-center gap-2">
                            <div className="inline-flex rounded-md border border-[var(--border-color)] bg-[var(--bg-elevated)] p-0.5">
                              <button
                                type="button"
                                onClick={() => setAccountDetailView('timeline')}
                                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                                  accountDetailView === 'timeline'
                                    ? 'bg-[var(--accent-primary)] text-white'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {t('history.timelineView', 'Timeline')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setAccountDetailView('spreadsheet')}
                                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                                  accountDetailView === 'spreadsheet'
                                    ? 'bg-[var(--accent-primary)] text-white'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {t('history.spreadsheetView', 'Spreadsheet')}
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setAccountActionSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
                              }
                              className="cw-btn py-1.5 px-2.5 text-[11px] font-mono"
                              title="Toggle newest/oldest"
                            >
                              {accountActionSortDir === 'desc' ? 'Newest ↓' : 'Oldest ↑'}
                            </button>

                            <button
                              type="button"
                              onClick={handleExportAccountActionsCsv}
                              disabled={selectedAccountActions.length === 0}
                              className="bg-[#3b9c88] hover:bg-[#318473] text-white font-semibold text-[11px] px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>CSV</span>
                            </button>
                          </div>
                        </div>

                        {/* Action Type Filter Pills for Selected Account */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[
                            { key: 'all', label: t('history.allActions', 'All Actions'), count: selectedAccountData.counts?.all || 0 },
                            { key: 'account_created', label: t('history.actionCreated', 'Account Created'), count: selectedAccountData.counts?.account_created || 0 },
                            { key: 'book_taken', label: t('history.actionBookTaken', 'Book Taken'), count: selectedAccountData.counts?.book_taken || 0 },
                            { key: 'book_returned', label: t('history.actionBookReturned', 'Book Returned'), count: selectedAccountData.counts?.book_returned || 0 },
                            { key: 'commented', label: t('history.actionCommented', 'Commented'), count: selectedAccountData.counts?.commented || 0 },
                            { key: 'book_requested', label: t('history.actionBookRequested', 'Requested'), count: selectedAccountData.counts?.book_requested || 0 }
                          ].map((chip) => (
                            <button
                              key={chip.key}
                              type="button"
                              onClick={() => setAccountActionFilter(chip.key)}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                accountActionFilter === chip.key
                                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <span>{chip.label}</span>
                              <span
                                className={`text-[10px] font-mono px-1 rounded ${
                                  accountActionFilter === chip.key
                                    ? 'bg-white/20 text-current'
                                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                                }`}
                              >
                                {chip.count}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Selected Account Actions Content */}
                      <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                        {selectedAccountActions.length === 0 ? (
                          <div className="py-14 text-center text-xs text-[var(--text-secondary)]">
                            No recorded actions found for this filter.
                          </div>
                        ) : accountDetailView === 'timeline' ? (
                          <div className="relative pl-6 space-y-3.5 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-[var(--border-color)]">
                            {selectedAccountActions.map((act, idx) => {
                              const meta = getActionMeta(act.actionType);
                              const Icon = meta.icon;
                              return (
                                <div
                                  key={act._id || idx}
                                  className="relative bg-[var(--bg-secondary)]/60 border border-[var(--border-color)] rounded-md p-3.5 hover:border-[var(--border-strong)] transition-colors"
                                >
                                  {/* Timeline dot */}
                                  <span
                                    className={`w-3 h-3 rounded-full absolute -left-[25px] top-4 ring-4 ring-[var(--bg-elevated)] ${meta.dotClass}`}
                                  />

                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                                    <span
                                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${meta.badgeClass}`}
                                    >
                                      <Icon className="w-3 h-3" />
                                      {meta.label}
                                    </span>
                                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                      {formatDateTime(act.occurredAt)}
                                    </span>
                                  </div>

                                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                                    {act.summary}
                                  </p>

                                  {/* Book details card for book actions / comments */}
                                  {act.bookName && (
                                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          navigate(`/book/${encodeURIComponent(act.bookBid || act.bookId)}`)
                                        }
                                        className="font-semibold text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <BookOpen className="w-3 h-3" />
                                        <span>{act.bookName}</span>
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </button>
                                      {act.bookAuthor && <span>by {act.bookAuthor}</span>}
                                      {act.bookBid && (
                                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-color)]">
                                          {act.bookBid}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {/* Star rating & Comment block */}
                                  {act.actionType === 'commented' && (
                                    <div className="mt-2.5 p-3 rounded bg-[var(--bg-elevated)] border border-purple-500/25 space-y-1.5">
                                      {act.rating && (
                                        <div className="flex items-center gap-1">
                                          {[1, 2, 3, 4, 5].map((n) => (
                                            <Star
                                              key={n}
                                              className={`w-3.5 h-3.5 ${
                                                n <= Number(act.rating)
                                                  ? 'text-amber-400 fill-amber-400'
                                                  : 'text-[var(--text-muted)] opacity-35'
                                              }`}
                                            />
                                          ))}
                                          <span className="ml-1 font-mono text-[11px] font-bold text-[var(--text-primary)]">
                                            {act.rating}/5
                                          </span>
                                        </div>
                                      )}
                                      {act.comment && (
                                        <p className="text-xs text-[var(--text-primary)] italic leading-relaxed">
                                          “{act.comment}”
                                        </p>
                                      )}
                                    </div>
                                  )}

                                  {/* Staff Attribution */}
                                  {act.performedByName && (
                                    <p className="text-[10px] text-[var(--text-muted)] mt-2">
                                      Handled by:{' '}
                                      <strong className="text-[var(--text-secondary)]">
                                        {act.performedByName}
                                      </strong>
                                      {act.performedByRole ? ` (${act.performedByRole})` : ''}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          /* Selected Account Spreadsheet View */
                          <div className="overflow-x-auto border border-[var(--border-color)] rounded-md">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead className="bg-[var(--bg-table-header)] border-b border-[var(--border-strong)] text-[10px] uppercase font-bold text-[var(--text-secondary)]">
                                <tr>
                                  <th className="py-2 px-2.5 border-r border-[var(--border-color)] text-center w-9">
                                    #
                                  </th>
                                  <th className="py-2 px-3 border-r border-[var(--border-color)] whitespace-nowrap">
                                    Date &amp; Time
                                  </th>
                                  <th className="py-2 px-3 border-r border-[var(--border-color)] whitespace-nowrap">
                                    Action
                                  </th>
                                  <th className="py-2 px-3 border-r border-[var(--border-color)]">
                                    Book / Subject
                                  </th>
                                  <th className="py-2 px-3 border-r border-[var(--border-color)]">
                                    Details / Comment
                                  </th>
                                  <th className="py-2 px-3 whitespace-nowrap">Handled By</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--border-color)]">
                                {selectedAccountActions.map((act, idx) => {
                                  const meta = getActionMeta(act.actionType);
                                  return (
                                    <tr
                                      key={act._id || idx}
                                      className={
                                        idx % 2 === 1
                                          ? 'bg-[var(--bg-secondary)]/40'
                                          : 'bg-[var(--bg-elevated)]'
                                      }
                                    >
                                      <td className="py-2 px-2.5 border-r border-[var(--border-color)] text-center font-mono text-[11px] text-[var(--text-muted)]">
                                        {idx + 1}
                                      </td>
                                      <td className="py-2 px-3 border-r border-[var(--border-color)] font-mono text-[11px] whitespace-nowrap">
                                        {formatDateTime(act.occurredAt)}
                                      </td>
                                      <td className="py-2 px-3 border-r border-[var(--border-color)] whitespace-nowrap">
                                        <span
                                          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${meta.badgeClass}`}
                                        >
                                          {meta.label}
                                        </span>
                                      </td>
                                      <td className="py-2 px-3 border-r border-[var(--border-color)]">
                                        {act.bookName ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              navigate(
                                                `/book/${encodeURIComponent(act.bookBid || act.bookId)}`
                                              )
                                            }
                                            className="font-semibold text-[var(--accent-primary)] hover:underline text-left cursor-pointer"
                                          >
                                            {act.bookName}
                                          </button>
                                        ) : (
                                          <span className="text-[var(--text-muted)]">—</span>
                                        )}
                                        {act.bookBid && (
                                          <div className="font-mono text-[10px] text-[var(--text-muted)]">
                                            {act.bookBid}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 border-r border-[var(--border-color)] max-w-[300px]">
                                        <div>{act.summary}</div>
                                        {act.comment && (
                                          <div className="text-[11px] text-purple-400 italic mt-0.5">
                                            ★ {act.rating}/5 — “{act.comment}”
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                                        {act.performedByName || 'Self'}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================
              TAB 3: ALL ACTIONS LOG (GLOBAL SPREADSHEET SORTABLE BY CLASS & ACTION)
              ======================================================================== */}
          {activeTab === 'actions' && (
            <div>
              {/* Filter & Sort Toolbar */}
              <div className="p-4 border-b border-[var(--border-color)] bg-[var(--bg-elevated)] space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={actionSearch}
                      onChange={(e) => setActionSearch(e.target.value)}
                      placeholder="Search account, class, book, comment, or staff..."
                      className="cw-input w-full pl-9 pr-8 py-1.5 text-xs"
                    />
                    {actionSearch && (
                      <button
                        type="button"
                        onClick={() => setActionSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Class Filter */}
                  <select
                    value={actionClassFilter}
                    onChange={(e) => setActionClassFilter(e.target.value)}
                    className="cw-select py-1.5 text-xs font-medium min-w-[140px]"
                  >
                    <option value="all">{t('history.allClasses', 'All Classes')}</option>
                    {classes.map((cls) => (
                      <option key={cls} value={cls}>
                        Class {cls}
                      </option>
                    ))}
                    <option value="__none__">{t('history.noClass', 'No Class / External')}</option>
                  </select>

                  {/* Action Type Filter */}
                  <select
                    value={actionTypeFilter}
                    onChange={(e) => setActionTypeFilter(e.target.value)}
                    className="cw-select py-1.5 text-xs font-medium min-w-[155px]"
                  >
                    <option value="all">{t('history.allActions', 'All Actions')}</option>
                    <option value="account_created">{t('history.actionCreated', 'Account Created')}</option>
                    <option value="book_taken">{t('history.actionBookTaken', 'Book Taken')}</option>
                    <option value="book_returned">{t('history.actionBookReturned', 'Book Returned')}</option>
                    <option value="commented">{t('history.actionCommented', 'Commented')}</option>
                    <option value="book_requested">{t('history.actionBookRequested', 'Borrow Requested')}</option>
                    <option value="book_request_cancelled">{t('history.actionRequestCancelled', 'Request Cancelled')}</option>
                    <option value="profile_updated">{t('history.actionProfileUpdated', 'Profile Updated')}</option>
                    <option value="role_changed">{t('history.actionRoleChanged', 'Role Changed')}</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleExportGlobalActionsCsv}
                    disabled={filteredSortedGlobalActions.length === 0}
                    className="bg-[#3b9c88] hover:bg-[#318473] text-white font-semibold text-xs px-3.5 py-1.5 rounded-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ml-auto"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t('history.exportCsv', 'Export CSV')}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)] flex items-center gap-1">
                      <Filter className="w-3.5 h-3.5" />
                      Date Range:
                    </span>
                    <input
                      type="date"
                      value={actionDateFrom}
                      onChange={(e) => setActionDateFrom(e.target.value)}
                      className="cw-input py-1 px-2 text-xs font-mono"
                    />
                    <span className="text-[var(--text-muted)]">–</span>
                    <input
                      type="date"
                      value={actionDateTo}
                      onChange={(e) => setActionDateTo(e.target.value)}
                      className="cw-input py-1 px-2 text-xs font-mono"
                    />
                    {(actionSearch ||
                      actionClassFilter !== 'all' ||
                      actionTypeFilter !== 'all' ||
                      actionDateFrom ||
                      actionDateTo) && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionSearch('');
                          setActionClassFilter('all');
                          setActionTypeFilter('all');
                          setActionDateFrom('');
                          setActionDateTo('');
                        }}
                        className="text-[11px] font-semibold text-rose-500 hover:underline px-2 py-1 cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Sort By:
                    </span>
                    <select
                      value={actionSortBy}
                      onChange={(e) => setActionSortBy(e.target.value)}
                      className="cw-select py-1 text-xs font-medium"
                    >
                      <option value="occurredAt">Date &amp; Time</option>
                      <option value="studentClass">Class</option>
                      <option value="accountFullName">Account Name</option>
                      <option value="actionType">Action Type</option>
                      <option value="bookName">Book Title</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setActionSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      className="cw-btn py-1 px-2.5 text-xs font-mono"
                    >
                      {actionSortDir === 'asc' ? 'ASC ↑' : 'DESC ↓'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Global Actions Spreadsheet */}
              <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-table-header)] shadow-xs">
                    <tr className="border-b-2 border-[var(--border-strong)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)] select-none">
                      <th className="py-2.5 px-2.5 border-r border-[var(--border-color)] text-center w-10 font-mono">
                        #
                      </th>
                      <th
                        onClick={() => handleToggleActionSort('occurredAt')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Date &amp; Time</span>
                          {renderSortIcon(actionSortBy, 'occurredAt', actionSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleActionSort('studentClass')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Class</span>
                          {renderSortIcon(actionSortBy, 'studentClass', actionSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleActionSort('accountFullName')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] min-w-[170px]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Account</span>
                          {renderSortIcon(actionSortBy, 'accountFullName', actionSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleActionSort('actionType')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] whitespace-nowrap"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Action Type</span>
                          {renderSortIcon(actionSortBy, 'actionType', actionSortDir)}
                        </div>
                      </th>
                      <th
                        onClick={() => handleToggleActionSort('bookName')}
                        className="py-2.5 px-3 border-r border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] min-w-[180px]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span>Book / Subject</span>
                          {renderSortIcon(actionSortBy, 'bookName', actionSortDir)}
                        </div>
                      </th>
                      <th className="py-2.5 px-3 border-r border-[var(--border-color)] min-w-[240px]">
                        Details &amp; Comment
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Handled By</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-[var(--border-color)]">
                    {loading ? (
                      <tr>
                        <td colSpan={8} className="py-16 text-center text-[var(--text-secondary)]">
                          Loading all account actions...
                        </td>
                      </tr>
                    ) : pagedGlobalActions.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-16 text-center text-[var(--text-secondary)]">
                          No recorded actions match your filters.
                        </td>
                      </tr>
                    ) : (
                      pagedGlobalActions.map((act, idx) => {
                        const rowNumber =
                          actionPageSize === 'all'
                            ? idx + 1
                            : (safeActionPage - 1) * actionPageSize + idx + 1;
                        const meta = getActionMeta(act.actionType);
                        const Icon = meta.icon;
                        return (
                          <tr
                            key={act._id || idx}
                            className={`hover:bg-[var(--bg-table-row-hover)] transition-colors ${
                              idx % 2 === 1 ? 'bg-[var(--bg-secondary)]/45' : 'bg-[var(--bg-elevated)]'
                            }`}
                          >
                            <td className="py-2 px-2.5 border-r border-[var(--border-color)] text-center font-mono text-[11px] text-[var(--text-muted)] bg-[var(--bg-secondary)]/60">
                              {rowNumber}
                            </td>
                            <td className="py-2 px-3 border-r border-[var(--border-color)] font-mono text-[11px] whitespace-nowrap">
                              {formatDateTime(act.occurredAt)}
                            </td>
                            <td className="py-2 px-3 border-r border-[var(--border-color)] whitespace-nowrap">
                              {act.studentClass ? (
                                <span className="px-2 py-0.5 rounded font-mono font-bold text-[11px] bg-[var(--accent-teal-subtle)] text-[var(--accent-teal)] border border-[var(--accent-teal)]/30">
                                  {act.studentClass}
                                </span>
                              ) : (
                                <span className="text-[var(--text-muted)]">—</span>
                              )}
                            </td>
                            <td className="py-2 px-3 border-r border-[var(--border-color)]">
                              {act.accountId ? (
                                <button
                                  type="button"
                                  onClick={() => handleInspectAccount(act.accountId)}
                                  className="font-semibold text-[var(--accent-primary)] hover:underline text-left cursor-pointer"
                                  title="Click to open this account's full history"
                                >
                                  {act.accountFullName}
                                </button>
                              ) : (
                                <span className="font-semibold">{act.accountFullName}</span>
                              )}
                              {act.accountEmail && (
                                <div className="text-[10px] text-[var(--text-muted)] truncate max-w-[180px]">
                                  {act.accountEmail}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 border-r border-[var(--border-color)] whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${meta.badgeClass}`}
                              >
                                <Icon className="w-3 h-3" />
                                {meta.label}
                              </span>
                            </td>
                            <td className="py-2 px-3 border-r border-[var(--border-color)] max-w-[220px]">
                              {act.bookName ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(`/book/${encodeURIComponent(act.bookBid || act.bookId)}`)
                                    }
                                    className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline text-left truncate block w-full cursor-pointer"
                                  >
                                    {act.bookName}
                                  </button>
                                  {act.bookBid && (
                                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                      {act.bookBid}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="text-[var(--text-muted)]">—</span>
                              )}
                            </td>
                            <td className="py-2 px-3 border-r border-[var(--border-color)] max-w-[320px]">
                              <div className="text-[var(--text-primary)]">{act.summary}</div>
                              {act.actionType === 'commented' && act.comment && (
                                <div className="mt-1 text-[11px] text-purple-400 italic line-clamp-2">
                                  ★ {act.rating}/5 — “{act.comment}”
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                              {act.performedByName || 'Self'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Global Actions Pagination Footer */}
              <div className="px-4 py-3 bg-[var(--bg-secondary)] border-t border-[var(--border-color)] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 text-[var(--text-secondary)]">
                  <span>
                    Showing{' '}
                    <strong className="text-[var(--text-primary)] font-mono">
                      {filteredSortedGlobalActions.length === 0
                        ? 0
                        : actionPageSize === 'all'
                        ? 1
                        : (safeActionPage - 1) * actionPageSize + 1}
                    </strong>
                    –
                    <strong className="text-[var(--text-primary)] font-mono">
                      {actionPageSize === 'all'
                        ? filteredSortedGlobalActions.length
                        : Math.min(safeActionPage * actionPageSize, filteredSortedGlobalActions.length)}
                    </strong>{' '}
                    of{' '}
                    <strong className="text-[var(--text-primary)] font-mono">
                      {filteredSortedGlobalActions.length}
                    </strong>{' '}
                    actions
                  </span>

                  <select
                    value={actionPageSize}
                    onChange={(e) => {
                      setActionPageSize(e.target.value === 'all' ? 'all' : Number(e.target.value));
                      setActionPage(1);
                    }}
                    className="cw-select py-1 px-2 text-xs font-mono"
                  >
                    <option value={25}>25 rows</option>
                    <option value={50}>50 rows</option>
                    <option value={100}>100 rows</option>
                    <option value="all">Show All</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeActionPage <= 1}
                    onClick={() => setActionPage(Math.max(1, safeActionPage - 1))}
                    className="cw-btn py-1 px-2.5 text-xs"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <span className="px-2 font-mono text-[11px] text-[var(--text-secondary)]">
                    {safeActionPage} / {actionTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeActionPage >= actionTotalPages}
                    onClick={() => setActionPage(Math.min(actionTotalPages, safeActionPage + 1))}
                    className="cw-btn py-1 px-2.5 text-xs"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
