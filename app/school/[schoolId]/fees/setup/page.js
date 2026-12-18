"use client";

import { useEffect, useState } from "react";
import {
  IndianRupee,
  Plus,
  Trash2,
  Save,
  Bus,
  Layers,
  Zap,
  X,
  Pencil,
  Copy,
  MoreVertical,
  MoreHorizontal,
  Logs,
  SquareChevronRight,
  ChevronRight,
  StepForward,
  CircleArrowRight
} from "lucide-react";
import { useSchool } from "@/context/SchoolContext";
import { useBranch } from "@/context/BranchContext";
import RequirePermission from "@/components/school/RequirePermission";
import { canManage } from "@/lib/school/permissionUtils";
import secureAxios from "@/lib/secureAxios";
import { toast } from "react-toastify";

export default function UnifiedFeeSetupPage() {
  const { schoolUser, classData, setLoading } = useSchool();
  const { branch, branchInfo } = useBranch();
  const [tab, setTab] = useState("heads");
  const [heads, setHeads] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [showAddHeadModal, setShowAddHeadModal] = useState(false);
  const [showRouteModal, setShowRouteModal] = useState(false);
  const [newHead, setNewHead] = useState({
    id: null,
    name: "",
    billingCycle: "monthly",
    pricingMode: "class_wise",
    termCount: 2,
    classAmounts: {},
  });
  const [newRoute, setNewRoute] = useState({ id: null, name: "", amount: "" });
  const [rateMenu, setRateMenu] = useState(null);
  const currentPlan = branchInfo?.plan || schoolUser?.plan || "trial";
  const editable = canManage(schoolUser, "fee.setup.manage", currentPlan);

  useEffect(() => {
    if (!rateMenu) return;
    const close = () => setRateMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [rateMenu]);

  const loadSetup = async () => {
    if (!branch) return;
    setLoading(true);
    try {
      const res = await secureAxios.get(`/api/school/fees/setup?branch=${branch}`);
      setHeads(res.data.heads || []);
      setRoutes(res.data.routes || []);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load fee setup");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (branch && schoolUser) loadSetup();
  }, [branch, schoolUser]);

  const handleSeedDefaults = async () => {
    setLoading(true);
    try {
      await secureAxios.post("/api/school/fees/setup", { branch, action: "seed_defaults" });
      toast.success("Standard fee heads added!");
      await loadSetup();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to seed defaults");
    } finally {
      setLoading(false);
    }
  };

  const openAddHead = () => {
    setNewHead({
      id: null,
      name: "",
      billingCycle: "monthly",
      pricingMode: "class_wise",
      termCount: 2,
      classAmounts: {},
    });
    setShowAddHeadModal(true);
  };

  const openEditHead = (h) => {
    setNewHead({
      id: h.id,
      name: h.name || "",
      billingCycle: h.billingCycle || "monthly",
      pricingMode: h.pricingMode || "class_wise",
      termCount: h.termCount || h.terms?.length || 2,
      classAmounts: h.classAmounts || {},
    });
    setShowAddHeadModal(true);
  };

  const handleAddHead = async (e) => {
    e.preventDefault();
    if (!newHead.name.trim()) return;
    setLoading(true);
    try {
      await secureAxios.post("/api/school/fees/setup", {
        branch,
        action: "upsert_head",
        head: {
          id: newHead.id || undefined,
          name: newHead.name,
          billingCycle: newHead.billingCycle,
          pricingMode: newHead.pricingMode,
          termCount: newHead.billingCycle === "multi_term" ? Math.max(2, Number(newHead.termCount || 2)) : 1,
          classAmounts: newHead.classAmounts || {},
        },
      });
      setShowAddHeadModal(false);
      toast.success(newHead.id ? "Fee head updated" : "Fee head added");
      await loadSetup();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save head");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteHead = async (id) => {
    setLoading(true);
    try {
      await secureAxios.post("/api/school/fees/setup", { branch, action: "delete_head", id });
      setHeads(prev => prev.filter(h => h.id !== id));
      toast.success("Fee head removed");
    } catch (err) {
      toast.error("Failed to remove head");
    } finally {
      setLoading(false);
    }
  };

  const updateClassAmount = (headId, classId, value) => {
    setHeads(prev => prev.map(h => {
      if (h.id !== headId) return h;
      return { ...h, classAmounts: { ...(h.classAmounts || {}), [classId]: value } };
    }));
  };

  const applyFirstClassStep = (headId, step = 0) => {
    if (!classData?.length) return;
    const firstClassId = classData[0].id;
    setHeads(prev => prev.map(h => {
      if (h.id !== headId) return h;
      const rawVal = h.classAmounts?.[firstClassId];
      if (rawVal === undefined || rawVal === "") {
        toast.info(`Enter an amount in ${classData[0].name} first`);
        return h;
      }
      const baseNum = Number(rawVal);
      if (Number.isNaN(baseNum)) {
        toast.info(`Enter a valid amount in ${classData[0].name} first`);
        return h;
      }
      const nextAmounts = { ...(h.classAmounts || {}) };
      classData.forEach((c, idx) => {
        nextAmounts[c.id] = String(baseNum + idx * step);
      });
      return { ...h, classAmounts: nextAmounts };
    }));
    setRateMenu(null);
  };

  const handleSaveMatrix = async () => {
    setLoading(true);
    try {
      await secureAxios.post("/api/school/fees/setup", { branch, action: "save_matrix", heads });
      toast.success("Fee rates saved successfully!");
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to save fee matrix");
    } finally {
      setLoading(false);
    }
  };

  const openAddRoute = () => {
    setNewRoute({ id: null, name: "", amount: "" });
    setShowRouteModal(true);
  };

  const openEditRoute = (r) => {
    setNewRoute({ id: r.id, name: r.name || "", amount: r.amount ?? "" });
    setShowRouteModal(true);
  };

  const handleAddRoute = async (e) => {
    e.preventDefault();
    if (!newRoute.name.trim()) return;
    setLoading(true);
    try {
      await secureAxios.post("/api/school/fees/setup", {
        branch,
        action: "upsert_route",
        route: {
          id: newRoute.id || undefined,
          name: newRoute.name,
          amount: newRoute.amount,
        },
      });
      setNewRoute({ id: null, name: "", amount: "" });
      setShowRouteModal(false);
      toast.success(newRoute.id ? "Route updated" : "Route saved");
      await loadSetup();
    } catch (err) {
      toast.error("Failed to save route");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRoute = async (id) => {
    setLoading(true);
    try {
      await secureAxios.post("/api/school/fees/setup", { branch, action: "delete_route", id });
      setRoutes(prev => prev.filter(r => r.id !== id));
      toast.success("Route removed");
    } catch (err) {
      toast.error("Failed to remove route");
    } finally {
      setLoading(false);
    }
  };

  return (
    <RequirePermission permission="fee.setup.view">
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-lg border border-(--primary)/20 bg-(--primary-soft) text-(--primary)">
              <IndianRupee size={20} />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-(--text)">Fee Setup</h1>
              <p className="text-xs font-medium text-(--text-muted)">
                Configure class-wise fees, multi-term exam fees, and transport routes
              </p>
            </div>
          </div>
          {editable && (
            <div className="flex items-center gap-2">
              {heads.length === 0 && (
                <button onClick={handleSeedDefaults} className="btn-outline font-medium flex items-center gap-1.5 text-sm">
                  <Zap size={15} /> Quick-Add Standard Fees
                </button>
              )}
              {tab === "heads" && (
                <button onClick={openAddHead} className="btn-primary font-medium flex items-center gap-1.5 text-sm">
                  <Plus size={16} /> Add Fee Head
                </button>
              )}
              {tab === "routes" && (
                <button onClick={openAddRoute} className="btn-primary font-medium flex items-center gap-1.5 text-sm">
                  <Plus size={16} /> Add Route
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-b border-(--border) pb-2">
          <button
            onClick={() => setTab("heads")}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition ${tab === "heads" ? "bg-(--primary) text-white" : "bg-(--bg-card) border border-(--border) text-(--text)"}`}
          >
            <Layers size={15} /> Fee Heads & Class Rates
          </button>
          <button
            onClick={() => setTab("routes")}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition ${tab === "routes" ? "bg-(--primary) text-white" : "bg-(--bg-card) border border-(--border) text-(--text)"}`}
          >
            <Bus size={15} /> Transport Routes
          </button>
        </div>

        {tab === "heads" && (
          <div className="bg-(--bg-card) border border-(--border) rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead className="bg-(--bg)/70 border-b border-(--border)">
                  <tr>
                    <th className="sticky left-0 z-20 bg-(--bg) px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-(--text-muted) min-w-56 border-r border-(--border)">
                      Fee Head
                    </th>
                    {(classData || []).map(c => (
                      <th key={c.id} className="px-2.5 py-3 text-center text-xs font-semibold uppercase tracking-wider text-(--text-muted) whitespace-nowrap min-w-24">
                        {c.name}
                      </th>
                    ))}
                    {editable && (
                      <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-(--text-muted)">
                        Actions
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border)">
                  {heads.length === 0 ? (
                    <tr>
                      <td colSpan={(classData?.length || 0) + 2} className="px-4 py-10 text-center text-(--text-muted)">
                        No fee heads configured yet. Click <strong>Add Fee Head</strong> or <strong>Quick-Add Standard Fees</strong> above.
                      </td>
                    </tr>
                  ) : heads.map(h => (
                    <tr key={h.id} className="group hover:bg-(--bg)/50 even:bg-(--bg)/20 transition">
                      <td className="sticky left-0 z-10 bg-(--bg-card) group-hover:bg-(--bg) px-4 py-3 border-r border-(--border) align-middle">
                        <div className="font-semibold text-(--text) text-sm">{h.name}</div>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-(--primary-soft) text-(--primary) font-medium capitalize">
                            {h.billingCycle === "multi_term" ? `${h.termCount || h.terms?.length || 2}x / Year` : h.billingCycle?.replace("_", " ")}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-(--bg) border border-(--border) text-(--text-muted) capitalize">
                            {h.pricingMode === "class_wise" ? "Class-wise" : h.pricingMode?.replace("_", " ")}
                          </span>
                        </div>
                      </td>
                      {h.pricingMode === "class_wise" ? (
                        (classData || []).map((c, idx) => (
                          <td key={c.id} className="px-2 py-2.5 text-center align-middle">
                            <div className="inline-flex items-center gap-1">
                              <div className="relative w-20">
                                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-(--text-muted) pointer-events-none">₹</span>
                                <input
                                  type="number"
                                  min="0"
                                  disabled={!editable}
                                  className="input w-full h-8 pl-5 pr-1.5 text-right text-xs font-medium"
                                  placeholder="0"
                                  value={h.classAmounts?.[c.id] ?? ""}
                                  onChange={e => updateClassAmount(h.id, c.id, e.target.value)}
                                />
                              </div>
                              {editable && idx === 0 && classData.length > 1 && (
                                <button
                                  type="button"
                                  title="Fill options across classes"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (rateMenu?.headId === h.id) {
                                      setRateMenu(null);
                                      return;
                                    }
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setRateMenu({ headId: h.id, top: rect.bottom + 6, left: rect.left });
                                  }}
                                  className={`h-8 w-8 shrink-0 rounded-lg flex items-center justify-center transition cursor-pointer ${rateMenu?.headId === h.id
                                    ? "bg-(--primary) text-white"
                                    : "bg-(--primary-soft) text-(--primary) hover:bg-(--primary)/15"
                                    }`}
                                >
                                  <CircleArrowRight size={18} />
                                </button>
                              )}
                            </div>
                          </td>
                        ))
                      ) : (
                        <td colSpan={Math.max(1, classData?.length || 1)} className="px-4 py-3 text-xs text-(--text-muted) italic">
                          {h.pricingMode === "per_student"
                            ? "Set per student via Transport Routes or Student Overrides at Fee Counter."
                            : "Entered on the spot at Fee Counter."}
                        </td>
                      )}
                      {editable && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap align-middle">
                          <button
                            onClick={() => openEditHead(h)}
                            title="Edit Fee Head"
                            className="p-1.5 text-blue-600 bg-blue-500/5 hover:bg-blue-500/15 rounded-lg mr-2.5 transition cursor-pointer"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            onClick={() => handleDeleteHead(h.id)}
                            title="Delete Fee Head"
                            className="p-1.5 text-(--danger) bg-(--danger)/5 hover:bg-(--danger)/15 rounded-lg transition cursor-pointer"
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {editable && heads.length > 0 && (
              <div className="px-5 py-3.5 border-t border-(--border) bg-(--bg) flex justify-end">
                <button onClick={handleSaveMatrix} className="btn-primary font-medium flex items-center gap-2 text-sm">
                  <Save size={16} /> Save All Class Rates
                </button>
              </div>
            )}
          </div>
        )}

        {tab === "routes" && (
          <div className="bg-(--bg-card) border border-(--border) rounded-2xl overflow-hidden shadow-xs">
            <table className="w-full text-sm">
              <thead className="bg-(--bg) border-b border-(--border)">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-(--text-muted)">Route Name</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-(--text-muted)">Monthly Amount</th>
                  {editable && <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-(--text-muted)">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border)">
                {routes.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-10 text-center text-(--text-muted)">
                      No transport routes added yet. Click <strong>Add Route</strong> above to add routes.
                    </td>
                  </tr>
                ) : routes.map(r => (
                  <tr key={r.id} className="hover:bg-(--bg)/50 even:bg-(--bg)/20 transition">
                    <td className="px-4 py-3 font-medium">{r.name}</td>
                    <td className="px-4 py-3 text-right font-semibold">₹ {r.amount}</td>
                    {editable && (
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          onClick={() => openEditRoute(r)}
                          title="Edit Route"
                          className="p-1.5 text-blue-600 bg-blue-500/5 hover:bg-blue-500/15 rounded-lg mr-1.5 transition cursor-pointer"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          onClick={() => handleDeleteRoute(r.id)}
                          title="Delete Route"
                          className="p-1.5 text-(--danger) bg-(--danger)/5 hover:bg-(--danger)/15 rounded-lg transition cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAddHeadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-(--border) bg-(--bg)">
              <h3 className="font-semibold text-base text-(--text)">{newHead.id ? "Edit Fee Head" : "Add New Fee Head"}</h3>
              <button onClick={() => setShowAddHeadModal(false)} className="p-1 rounded-lg hover:bg-(--border)/40 text-(--text-muted)">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAddHead} className="p-5 space-y-4 text-sm">
              <div className="space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">Fee Name</label>
                <input
                  required
                  className="input w-full h-10"
                  placeholder="e.g. Exam Fee, Tuition Fee"
                  value={newHead.name}
                  onChange={e => setNewHead(p => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">Billing Cycle</label>
                <select
                  className="input w-full h-10"
                  value={newHead.billingCycle}
                  onChange={e => setNewHead(p => ({ ...p, billingCycle: e.target.value }))}
                >
                  <option value="monthly">Monthly (Every Month)</option>
                  <option value="multi_term">Multiple Times / Year (Exams, Terms)</option>
                  <option value="yearly">Yearly (Once a Year)</option>
                  <option value="one_time">One-Time (Admission)</option>
                  <option value="on_demand">On-Demand (Fine / Misc at Counter)</option>
                </select>
              </div>
              {newHead.billingCycle === "multi_term" && (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-(--text-muted)">Number of Times per Year</label>
                  <input
                    type="number"
                    min="2"
                    max="12"
                    required
                    className="input w-full h-10"
                    placeholder="e.g. 2 or 3"
                    value={newHead.termCount}
                    onChange={e => setNewHead(p => ({ ...p, termCount: e.target.value }))}
                  />
                </div>
              )}
              <div className="space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">Pricing Type</label>
                <select
                  className="input w-full h-10"
                  value={newHead.pricingMode}
                  onChange={e => setNewHead(p => ({ ...p, pricingMode: e.target.value }))}
                >
                  <option value="class_wise">Standard by Class</option>
                  <option value="per_student">Custom per Student (Transport / Hostel)</option>
                  <option value="on_demand">Entered at Counter (Fine / Misc)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAddHeadModal(false)} className="btn-outline">Cancel</button>
                <button type="submit" className="btn-primary flex items-center gap-1.5">
                  {newHead.id ? <><Save size={16} /> Save Changes</> : <><Plus size={16} /> Add Fee Head</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showRouteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-(--bg-card) border border-(--border) rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-(--border) bg-(--bg)">
              <h3 className="font-semibold text-base text-(--text)">{newRoute.id ? "Edit Transport Route" : "Add Transport Route"}</h3>
              <button onClick={() => setShowRouteModal(false)} className="p-1 rounded-lg hover:bg-(--border)/40 text-(--text-muted)">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAddRoute} className="p-5 space-y-4 text-sm">
              <div className="space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">Route / Distance Slab</label>
                <input
                  required
                  className="input w-full h-10"
                  placeholder="e.g. Route 1 (0 - 5 km)"
                  value={newRoute.name}
                  onChange={e => setNewRoute(p => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-(--text-muted)">Monthly Fee (₹)</label>
                <input
                  type="number"
                  min="0"
                  required
                  className="input w-full h-10"
                  placeholder="e.g. 800"
                  value={newRoute.amount}
                  onChange={e => setNewRoute(p => ({ ...p, amount: e.target.value }))}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowRouteModal(false)} className="btn-outline">Cancel</button>
                <button type="submit" className="btn-primary flex items-center gap-1.5">
                  {newRoute.id ? <><Save size={16} /> Save Changes</> : <><Plus size={16} /> Add Route</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {rateMenu && (
        <div
          onClick={e => e.stopPropagation()}
          style={{ top: rateMenu.top, left: rateMenu.left }}
          className="fixed z-50 w-44 rounded-lg bg-(--bg-card) border border-(--border) shadow-lg py-1.5 text-left"
        >
          <button
            type="button"
            onClick={() => applyFirstClassStep(rateMenu.headId, 0)}
            className="w-full rounded-none px-3 py-1.5 text-xs font-medium text-(--text) hover:bg-(--primary-soft) hover:text-(--primary) flex items-center justify-between transition cursor-pointer"
          >
            <span>Copy Value to All</span>
            <Copy size={12} />
          </button>
          {[50, 100, 500].map(step => (
            <button
              key={step}
              type="button"
              onClick={() => applyFirstClassStep(rateMenu.headId, step)}
              className="w-full rounded-none px-3 py-1.5 text-xs font-medium text-(--text) hover:bg-(--primary-soft) hover:text-(--primary) flex items-center justify-between transition cursor-pointer"
            >
              <span>Value + {step}</span>
              <span className="text-[10px] font-semibold text-(--text-muted)">+{step}/cls</span>
            </button>
          ))}
        </div>
      )}
    </RequirePermission>
  );
}
