"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  UserCog,
  Users,
  UserCheck,
  UserX,
  Briefcase,
  Search,
  SearchX,
  X,
  UserPlus,
  Copy,
  Check,
  ArrowUpRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Phone,
} from "lucide-react";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import RequirePermission from "@/components/school/RequirePermission";
import { canManage } from "@/lib/school/permissionUtils";
import { toast } from "react-toastify";

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "E";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function extractIdNumber(id) {
  const m = String(id || "").match(/(\d+)$/);
  return m ? parseInt(m[1], 10) : 0;
}

export default function EmployeeListPage() {
  const { schoolUser, employeeData } = useSchool();
  const { branchInfo } = useBranch();

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortConfig, setSortConfig] = useState({ key: "employeeId", direction: "desc" });
  const [copiedId, setCopiedId] = useState("");

  const currentPlan = branchInfo?.plan || schoolUser?.plan || "trial";
  const canAdmit = canManage(schoolUser, "employee.admit.manage", currentPlan);
  const employees = Array.isArray(employeeData) ? employeeData : [];

  const { roles, roleCounts } = useMemo(() => {
    const counts = {};
    employees.forEach(emp => {
      if (emp?.role) {
        const r = String(emp.role);
        counts[r] = (counts[r] || 0) + 1;
      }
    });
    return {
      roles: Object.keys(counts).sort((a, b) => a.localeCompare(b)),
      roleCounts: counts,
    };
  }, [employees]);

  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    employees.forEach(emp => {
      if (String(emp?.status || "").toLowerCase() === "active") active++;
      else inactive++;
    });
    return {
      total: employees.length,
      active,
      inactive,
      rolesCount: roles.length,
    };
  }, [employees, roles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = employees.filter(emp => {
      const isActive = String(emp?.status || "").toLowerCase() === "active";
      if (statusFilter === "active" && !isActive) return false;
      if (statusFilter === "inactive" && isActive) return false;
      if (roleFilter !== "all" && String(emp?.role || "") !== roleFilter) {
        return false;
      }
      if (!q) return true;
      return [emp?.name, emp?.employeeId, emp?.mobile, emp?.role]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });

    const dir = sortConfig.direction === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      let cmp = 0;
      if (sortConfig.key === "employeeId") {
        cmp = extractIdNumber(a?.employeeId) - extractIdNumber(b?.employeeId);
      } else if (sortConfig.key === "name") {
        cmp = String(a?.name || "").localeCompare(String(b?.name || ""));
      } else if (sortConfig.key === "role") {
        cmp = String(a?.role || "").localeCompare(String(b?.role || ""));
      } else if (sortConfig.key === "mobile") {
        cmp = String(a?.mobile || "").localeCompare(String(b?.mobile || ""));
      } else if (sortConfig.key === "status") {
        cmp = String(a?.status || "").localeCompare(String(b?.status || ""));
      }
      if (cmp !== 0) return cmp * dir;
      return (extractIdNumber(b?.employeeId) - extractIdNumber(a?.employeeId));
    });
  }, [employees, search, roleFilter, statusFilter, sortConfig]);

  const hasFilters = Boolean(search.trim()) || roleFilter !== "all" || statusFilter !== "all";

  const handleSort = (key) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === "asc" ? "desc" : "asc",
    }));
  };

  const getSortIcon = (key) => {
    if (sortConfig.key !== key) return <ArrowUpDown size={13} className="opacity-45" />;
    return sortConfig.direction === "asc"
      ? <ArrowUp size={13} className="text-(--primary)" />
      : <ArrowDown size={13} className="text-(--primary)" />;
  };

  const resetFilters = () => {
    setSearch("");
    setRoleFilter("all");
    setStatusFilter("all");
    setSortConfig({ key: "employeeId", direction: "desc" });
  };

  const handleCopyMobile = async (emp) => {
    const num = String(emp?.mobile || "").trim();
    if (!num) return;
    try {
      await navigator.clipboard.writeText(num);
      setCopiedId(emp.uid || emp.employeeId);
      toast.success("Mobile number copied");
      setTimeout(() => setCopiedId(""), 1500);
    } catch {
      toast.error("Failed to copy mobile number");
    }
  };

  return (
    <RequirePermission permission="employee.profile.view">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-lg shadow-sm border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
              <UserCog size={20} />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-(--text)">Employees</h1>
              <p className="text-xs font-semibold text-(--text-muted)">
                {branchInfo?.name || "Main Campus"} · Manage teaching &amp; staff profiles
              </p>
            </div>
          </div>
          {canAdmit && schoolUser?.schoolId && (
            <Link
              href={`/school/${schoolUser.schoolId}/employees/admit`}
              className="btn-primary h-10 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0"
            >
              <UserPlus size={15} />
              Admit Employee
            </Link>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard label="Total Employees" value={stats.total} icon={Users} tone="primary" />
          <KpiCard label="Active Staff" value={stats.active} icon={UserCheck} tone="success" />
          <KpiCard label="Inactive Staff" value={stats.inactive} icon={UserX} tone="danger" />
          <KpiCard label="Roles" value={stats.rolesCount} icon={Briefcase} tone="info" />
        </div>

        <div className="bg-(--bg-card) border border-(--border) rounded-lg p-4 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text-muted)" />
              <input
                className="input w-full h-10 pl-10 pr-9 text-xs font-medium"
                placeholder="Search by name, employee ID, role or mobile..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-(--text-muted) hover:text-(--text) hover:bg-(--bg) cursor-pointer"
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-10 px-3.5 rounded-lg border border-(--border) bg-(--bg) hover:border-(--primary)/40 hover:text-(--primary) text-xs font-semibold text-(--text-muted) transition cursor-pointer inline-flex items-center gap-1.5 shrink-0"
              >
                <X size={13} />
                Reset
              </button>
            )}
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="inline-flex p-1 rounded-lg bg-(--bg) border border-(--border) items-center gap-1 overflow-x-auto max-w-full">
              {[
                { id: "all", label: "All", count: stats.total },
                { id: "active", label: "Active", count: stats.active },
                { id: "inactive", label: "Inactive", count: stats.inactive },
              ].map(opt => {
                const isSelected = statusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatusFilter(opt.id)}
                    className={`h-8 px-3 rounded-md text-xs font-semibold transition inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${isSelected
                      ? "bg-(--primary) text-white shadow-xs"
                      : "text-(--text-muted) hover:text-(--text)"
                      }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full leading-none ${isSelected
                        ? "bg-white/20 text-white"
                        : "bg-(--bg-card) text-(--text-muted) border border-(--border)"
                        }`}
                    >
                      {opt.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="inline-flex p-1 rounded-lg bg-(--bg) border border-(--border) items-center gap-1 overflow-x-auto max-w-full">
              {[
                { id: "all", label: "All Roles", count: stats.total },
                ...roles.map(r => ({ id: r, label: r, count: roleCounts[r] || 0 })),
              ].map(opt => {
                const isSelected = roleFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRoleFilter(opt.id)}
                    className={`h-8 px-3 rounded-md text-xs font-semibold transition inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${isSelected
                      ? "bg-(--primary) text-white shadow-xs"
                      : "text-(--text-muted) hover:text-(--text)"
                      }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full leading-none ${isSelected
                        ? "bg-white/20 text-white"
                        : "bg-(--bg-card) text-(--text-muted) border border-(--border)"
                        }`}
                    >
                      {opt.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-(--border) text-xs font-medium text-(--text-muted)">
            <span>
              Showing <span className="font-semibold text-(--text)">{filtered.length}</span> of{" "}
              <span className="font-semibold text-(--text)">{employees.length}</span> employees
            </span>
            <span className="text-[11px] font-medium text-(--text-muted)">
              Sorted by{" "}
              <span className="font-semibold text-(--text)">
                {sortConfig.key === "employeeId" ? "Employee ID" : sortConfig.key} ({sortConfig.direction.toUpperCase()})
              </span>
            </span>
          </div>
        </div>

        <div className="bg-(--bg-card) border border-(--border) rounded-xl overflow-hidden shadow-xs">
          {filtered.length === 0 ? (
            <div className="p-10 text-center flex flex-col items-center">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-600 flex items-center justify-center mb-3">
                <SearchX size={26} />
              </div>
              <h3 className="text-sm font-semibold text-(--text)">No Employees Found</h3>
              <p className="text-xs font-medium text-(--text-muted) mt-1 max-w-sm">
                {hasFilters
                  ? "No staff members match your active search or filters."
                  : "No employees have been added to this branch yet."}
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="btn-outline mt-4 h-9 px-4 text-xs font-semibold cursor-pointer"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left whitespace-nowrap">
                <thead>
                  <tr className="bg-(--bg-soft) border-b border-(--border)">
                    <th className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-(--text-muted)">
                      <button
                        type="button"
                        onClick={() => handleSort("employeeId")}
                        className="inline-flex text-xs items-center gap-1.5 hover:text-(--text) transition cursor-pointer uppercase"
                      >
                        Employee {getSortIcon("employeeId")}
                      </button>
                    </th>
                    <th className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-(--text-muted)">
                      <button
                        type="button"
                        onClick={() => handleSort("role")}
                        className="inline-flex text-xs items-center gap-1.5 hover:text-(--text) transition cursor-pointer uppercase"
                      >
                        Role {getSortIcon("role")}
                      </button>
                    </th>
                    <th className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-(--text-muted)">
                      <button
                        type="button"
                        onClick={() => handleSort("mobile")}
                        className="inline-flex text-xs items-center gap-1.5 hover:text-(--text) transition cursor-pointer uppercase"
                      >
                        Mobile {getSortIcon("mobile")}
                      </button>
                    </th>
                    <th className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-(--text-muted)">
                      <button
                        type="button"
                        onClick={() => handleSort("status")}
                        className="inline-flex text-xs items-center gap-1.5 hover:text-(--text) transition cursor-pointer uppercase"
                      >
                        Status {getSortIcon("status")}
                      </button>
                    </th>
                    <th className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-(--text-muted) text-right">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border)">
                  {filtered.map(emp => {
                    const isActive = String(emp?.status || "").toLowerCase() === "active";
                    const rowKey = emp?.uid || emp?.employeeId;
                    const isCopied = copiedId === rowKey;
                    return (
                      <tr key={rowKey} className="hover:bg-(--bg)/50 transition-colors">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-(--primary-soft) border border-(--primary)/20 text-(--primary) text-xs font-semibold flex items-center justify-center shrink-0">
                              {getInitials(emp?.name)}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-(--text) capitalize truncate">
                                {emp?.name || "--"}
                              </div>
                              <div className="text-[11px] font-mono font-semibold text-(--primary)">
                                {emp?.employeeId || "--"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium bg-(--bg) border border-(--border) text-(--text)">
                            {emp?.role || "--"}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          {emp?.mobile ? (
                            <div className="inline-flex items-center gap-2">
                              <a
                                href={`tel:${emp.mobile}`}
                                className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-(--text) hover:text-(--primary) transition"
                              >
                                <Phone size={12} className="text-(--text-muted)" />
                                {emp.mobile}
                              </a>
                              <button
                                type="button"
                                onClick={() => handleCopyMobile(emp)}
                                title="Copy mobile number"
                                className="p-1 rounded-md text-(--text-muted) hover:text-(--primary) hover:bg-(--primary-soft) transition cursor-pointer"
                              >
                                {isCopied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-(--text-muted)">--</span>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold uppercase border ${isActive
                              ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                              : "bg-red-500/10 text-red-600 border-red-500/20"
                              }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${isActive ? "bg-emerald-500" : "bg-red-500"}`} />
                            {emp?.status || "unknown"}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Link
                            href={`/school/${schoolUser?.schoolId}/employees/${emp?.uid}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-(--bg) border border-(--border) hover:bg-(--primary-soft) hover:text-(--primary) hover:border-(--primary)/30 text-xs font-semibold text-(--text) transition"
                          >
                            View Profile
                            <ArrowUpRight size={13} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </RequirePermission>
  );
}

function KpiCard({ label, value, icon: Icon, tone }) {
  const styles = {
    primary: {
      card: "from-(--primary-soft)/50 via-(--bg-card) to-(--bg-card)",
      icon: "bg-(--primary-soft) text-(--primary) border-(--primary)/20",
    },
    success: {
      card: "from-emerald-500/10 via-(--bg-card) to-(--bg-card)",
      icon: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
    },
    danger: {
      card: "from-red-500/10 via-(--bg-card) to-(--bg-card)",
      icon: "bg-red-500/10 text-red-600 border-red-500/20",
    },
    info: {
      card: "from-sky-500/10 via-(--bg-card) to-(--bg-card)",
      icon: "bg-sky-500/10 text-sky-600 border-sky-500/20",
    },
  };
  const s = styles[tone] || styles.primary;

  return (
    <div className={`rounded-xl border border-(--border) bg-gradient-to-br ${s.card} p-4 shadow-xs flex items-center justify-between gap-3`}>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-(--text-muted)">{label}</p>
        <h3 className="text-2xl font-bold text-(--text)">
          {String(value ? value == 0 ? '--' : value.toString().padStart(2, "0") : '--')}
        </h3>
      </div>
      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${s.icon}`}>
        <Icon size={18} />
      </div>
    </div>
  );
}
