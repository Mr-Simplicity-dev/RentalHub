import {getReviewStatusLabel} from '../../utils/verificationStatus';
import { createPortal } from 'react-dom';
import React, { useEffect, useMemo, useState } from "react";
import { FaDownload, FaSearch, FaUserPlus } from "react-icons/fa";
import api from "../../services/api";
import { toast } from "react-toastify";
import OnlineStatusBadge from "../calls/OnlineStatusBadge";
import PaginationControls from "./PaginationControls";

const ROLE_TABS = [
  { id: "all", label: "All Users" },
  { id: "tenant", label: "Tenants" },
  { id: "landlord", label: "Landlords" },
  { id: "agent", label: "Agents" },
];

const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;

const UsersTab = ({
  users,
  selectedUsers,
  userLookup = "",
  setUserLookup,
  searchUsers,
  setSelectedUsers,
  bulkUsers,
  verifyIdentity,
  promoteUser,
  banUser,
  unbanUser,
  deleteUser,
  onRevalidationCreated,
}) => {
  const [selectedUserForModal, setSelectedUserForModal] = useState(null);
  const [sendingNotification, setSendingNotification] = useState(false);
  const [revalidationAction, setRevalidationAction] = useState({
    open: false,
    user: null,
    fields: [],
    reason: "",
    instructions: "",
    due_at: "",
    submitting: false,
    error: "",
  });
  const [accountAction, setAccountAction] = useState({
    open: false,
    user: null,
    action: "",
    reason: "",
  });
  const [accountActionError, setAccountActionError] = useState("");
  const [accountActionBusy, setAccountActionBusy] = useState(false);
  const [roleTab, setRoleTab] = useState(() => { const t = new URLSearchParams(window.location.search).get("user_type"); return ["tenant","landlord","agent"].includes(t) ? t : "all"; });
  const [statusFilter, setStatusFilter] = useState("all");
  const [verifiedFilter, setVerifiedFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const notifyUser = async (user) => {
    if (sendingNotification) return;
    setSendingNotification(true);
    try {
      const steps = [];
      if (!user.email_verified) steps.push("Verify your email address");
      if (!user.phone_verified) steps.push("Verify your phone number");
      if (!user.passport_photo_url) steps.push("Capture your live face photo in Profile");
      if (!user.nin && !user.international_passport_number) steps.push("Provide your NIN or International Passport number");

      const message = steps.length > 0
        ? `You have pending verification steps:\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nPlease complete these steps to proceed with your account verification.`
        : "Your account verification is complete. No action needed at this time.";

      await api.post(`/super/users/${user.id}/verification-reminder`, { message });
      toast.success("Verification reminder sent successfully. The user will see it in their notification bell.");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to send verification reminder");
    } finally {
      setSendingNotification(false);
    }
  };

  const toggleRevalidationField = (field) => {
    setRevalidationAction((previous) => ({
      ...previous,
      error: "",
      fields: previous.fields.includes(field)
        ? previous.fields.filter((item) => item !== field)
        : [
            ...previous.fields.filter((item) =>
              field === "nin"
                ? item !== "international_passport"
                : field === "international_passport"
                ? item !== "nin"
                : true
            ),
            field,
          ],
    }));
  };

  const openRevalidationRequest = (user) => {
    setRevalidationAction({
      open: true,
      user,
      fields: [...(user?.passport_photo_url ? [] : ["live_photo"]), ...((user?.nin || user?.international_passport_number) ? [] : [user?.identity_document_type === "passport" ? "international_passport" : "nin"])],
      reason: "",
      instructions: "",
      due_at: "",
      submitting: false,
      error: "",
    });
  };

  const submitRevalidationRequest = async () => {
    const reason = revalidationAction.reason.trim();
    if (!revalidationAction.fields.length) {
      setRevalidationAction((previous) => ({ ...previous, error: "Select at least one credential." }));
      return;
    }
    if (reason.length < 5) {
      setRevalidationAction((previous) => ({ ...previous, error: "Provide a clear reason." }));
      return;
    }

    setRevalidationAction((previous) => ({ ...previous, submitting: true, error: "" }));
    try {
      await api.post(`/super/users/${revalidationAction.user.id}/credential-revalidation`, {
        requested_fields: revalidationAction.fields,
        reason,
        instructions: revalidationAction.instructions.trim(),
        due_at: revalidationAction.due_at || null,
      });
      toast.success("Credential revalidation request sent");
      onRevalidationCreated?.();
      setRevalidationAction({
        open: false,
        user: null,
        fields: [],
        reason: "",
        instructions: "",
        due_at: "",
        submitting: false,
        error: "",
      });
      setSelectedUserForModal(null);
    } catch (error) {
      setRevalidationAction((previous) => ({
        ...previous,
        submitting: false,
        error: error.response?.data?.message || "Failed to create revalidation request",
      }));
    }
  };

  // The parent passes the full loaded list; tabs, filters, export and
  // pagination below all work on that real data (admins stay excluded,
  // as before — they are managed under Admin Management).
  const baseUsers = useMemo(
    () => (users || []).filter((u) => ["tenant", "landlord", "agent"].includes(u.user_type)),
    [users]
  );

  const roleCounts = useMemo(() => {
    const counts = { all: baseUsers.length, tenant: 0, landlord: 0, agent: 0 };
    baseUsers.forEach((u) => { counts[u.user_type] += 1; });
    return counts;
  }, [baseUsers]);

  const filteredUsers = useMemo(
    () =>
      baseUsers.filter((u) => {
        if (roleTab !== "all" && u.user_type !== roleTab) return false;
        if (statusFilter === "active" && !u.is_active) return false;
        if (statusFilter === "inactive" && u.is_active) return false;
        if (verifiedFilter === "verified" && !u.identity_verified) return false;
        if (verifiedFilter === "pending" && u.identity_verified) return false;
        return true;
      }),
    [baseUsers, roleTab, statusFilter, verifiedFilter]
  );

  const filtersActive = roleTab !== "all" || statusFilter !== "all" || verifiedFilter !== "all";

  const totalPages = Math.max(Math.ceil(filteredUsers.length / pageSize), 1);
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * pageSize;
  const visibleUsers = filteredUsers.slice(pageStart, pageStart + pageSize);

  useEffect(() => {
    setPage(1);
  }, [roleTab, statusFilter, verifiedFilter, pageSize, users]);

  const clearFilters = () => {
    setRoleTab("all");
    setStatusFilter("all");
    setVerifiedFilter("all");
  };

  const exportUsersCsv = () => {
    if (!filteredUsers.length) return;
    const header = ["ID", "Name", "Email", "Phone", "Role", "Active", "Identity Verified", "Verified By", "Work Count", "Joined"];
    const rows = filteredUsers.map((u) => [
      u.id,
      u.full_name,
      u.email,
      u.phone,
      u.user_type,
      u.is_active ? "Active" : "Inactive",
      u.identity_verified ? "Verified" : "Pending",
      u.identity_verified_by_name,
      u.credentials_verified_count ?? 0,
      u.created_at ? new Date(u.created_at).toISOString().slice(0, 10) : "",
    ]);
    // Identity numbers (NIN/passport) are deliberately not exported.
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `users-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredUsers.length} user${filteredUsers.length === 1 ? "" : "s"} to CSV`);
  };

  const toggleUser = (id) => {
    setSelectedUsers((prev) =>
      prev.includes(id)
        ? prev.filter((i) => i !== id)
        : [...prev, id]
    );
  };

  const toggleAll = (checked) => {
    if (checked) {
      setSelectedUsers(visibleUsers.map((u) => u.id));
    } else {
      setSelectedUsers([]);
    }
  };

  const openAccountAction = (user, action) => {
    setAccountActionError("");
    setAccountAction({
      open: true,
      user,
      action,
      reason: "",
    });
  };

  const closeAccountAction = () => {
    setAccountActionError("");
    setAccountAction({
      open: false,
      user: null,
      action: "",
      reason: "",
    });
  };

  const submitAccountAction = async () => {
    const { user, action, reason } = accountAction;
    const normalizedReason = reason.trim();

    if ((action === "ban" || action === "delete" || action === "bulk_ban" || action === "bulk_verify" || action === "verify" || action === "promote" || action === "bulk_promote") && !normalizedReason) {
      setAccountActionError(action === "delete" ? "Deletion reason is required." : "A decision reason is required.");
      return;
    }

    setAccountActionBusy(true);
    try {
      if (action === "verify") {
        if (!user.passport_photo_url || !(user.nin || user.international_passport_number)) { setAccountActionError("The user must submit their face photo and NIN or passport before approval."); return; }
        const completed = await verifyIdentity(user.id, normalizedReason);
        if (completed === false) { setAccountActionError("Approval was not completed. Check the review message and try again."); return; }
      } else if (action === "promote") {
        await promoteUser(user.id, normalizedReason);
      } else if (action === "ban") {
        await banUser(user.id, normalizedReason);
      } else if (action === "unban") {
        await unbanUser(user.id, normalizedReason);
      } else if (action === "delete") {
        await deleteUser(user.id, normalizedReason);
      } else if(action==='bulk_promote'){
        const completed=await bulkUsers('promote',normalizedReason);
        if(completed===false){setAccountActionError('Promotion was not completed.');return;}
        setSelectedUsers([]);
      } else if(action==='bulk_verify'){
        const completed=await bulkUsers('verify',normalizedReason);
        if(completed===false){setAccountActionError('Verification was not completed. Check the identity review message and try again.');return;}
        setSelectedUsers([]);
      } else if (action === "bulk_ban") {
        await bulkUsers("ban", normalizedReason);
        setSelectedUsers([]);
      }
    } catch (err) {
      setAccountActionError(err.response?.data?.message || "Account action failed");
      return;
    } finally {
      setAccountActionBusy(false);
    }

    closeAccountAction();
  };

  return (
    <div className="space-y-4 animate-fadeIn">

      {/* HEADER — title + Export + Add User (no hero) */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Users</h2>
          <p className="mt-1 text-sm text-gray-600">
            {filtersActive
              ? `Showing ${filteredUsers.length} of ${baseUsers.length} loaded users`
              : `${baseUsers.length} loaded user${baseUsers.length === 1 ? "" : "s"} — tenants, landlords and agents`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportUsersCsv}
            disabled={!filteredUsers.length}
            className="btn btn-secondary max-sm:min-h-11"
            title={filteredUsers.length ? "Download the filtered users as CSV" : "No users to export"}
          >
            <FaDownload className="mr-2" aria-hidden="true" />
            Export
          </button>
          <a
            href="/admin/assisted-registration"
            className="btn bg-blue-600 text-white shadow-md hover:bg-blue-700 focus:ring-blue-500 max-sm:min-h-11"
          >
            <FaUserPlus className="mr-2" aria-hidden="true" />
            Add User
          </a>
        </div>
      </div>

      {/* ROLE TABS */}
      <div className="flex flex-wrap gap-1 border-b border-soft" role="tablist" aria-label="Filter users by role">
        {ROLE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={roleTab === tab.id}
            onClick={() => setRoleTab(tab.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition max-sm:min-h-11 ${
              roleTab === tab.id
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-gray-600 hover:border-gray-300 hover:text-gray-900"
            }`}
          >
            {tab.label}
            <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${
              roleTab === tab.id ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-600"
            }`}>
              {roleCounts[tab.id]}
            </span>
          </button>
        ))}
      </div>

      {/* SEARCH + FILTERS */}
      <div className="flex flex-wrap items-end gap-2 rounded-xl2 border border-soft bg-white p-3 shadow-card">
        {searchUsers && (
          <form className="flex min-w-0 flex-1 basis-72 flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void searchUsers(); }}>
            <label className="min-w-0 flex-1 basis-56 text-sm font-medium text-gray-700">
              Find a user
              <span className="relative mt-1 block">
                <FaSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                <input type="search" value={userLookup} onChange={(event) => setUserLookup(event.target.value)}
                  placeholder="Name, email, phone or account ID" className="input w-full pl-9" />
              </span>
            </label>
            <button className="btn bg-blue-600 text-white hover:bg-blue-700 focus:ring-blue-500 max-sm:min-h-11" type="submit">Search</button>
          </form>
        )}
        <label className="text-sm font-medium text-gray-700">
          Status
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="input mt-1 w-auto">
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <label className="text-sm font-medium text-gray-700">
          Identity
          <select value={verifiedFilter} onChange={(event) => setVerifiedFilter(event.target.value)} className="input mt-1 w-auto">
            <option value="all">All</option>
            <option value="verified">Verified</option>
            <option value="pending">Pending</option>
          </select>
        </label>
        {filtersActive && (
          <button type="button" onClick={clearFilters} className="btn btn-secondary max-sm:min-h-11">
            Clear filters
          </button>
        )}
      </div>

      {/* BULK ACTION BAR */}
      {selectedUsers.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl2 border border-blue-200 bg-blue-50 p-3 shadow-card">
          <span className="text-sm font-medium text-gray-700">
            {selectedUsers.length} selected
          </span>

          <button
            onClick={() => openAccountAction(null, "bulk_ban")}
            className="rounded-lg bg-red-600 px-3 py-1 text-sm text-white transition-colors hover:bg-red-700 max-sm:min-h-11 max-sm:min-w-11"
          >
            Ban
          </button>

          <button
            onClick={() => openAccountAction(null,"bulk_verify")}
            className="rounded-lg bg-green-600 px-3 py-1 text-sm text-white transition-colors hover:bg-green-700 max-sm:min-h-11 max-sm:min-w-11"
          >
            Verify
          </button>

          <button
            onClick={() => openAccountAction(null, "bulk_promote")}
            className="rounded-lg bg-blue-600 px-3 py-1 text-sm text-white transition-colors hover:bg-blue-700 max-sm:min-h-11 max-sm:min-w-11"
          >
            Make Admin
          </button>

          <button
            type="button"
            onClick={() => setSelectedUsers([])}
            className="rounded-lg border border-soft bg-white px-3 py-1 text-sm text-gray-700 transition hover:bg-gray-50 max-sm:min-h-11"
          >
            Clear selection
          </button>
        </div>
      )}

      {/* TABLE */}

      <div className="rounded-xl2 border border-soft bg-white shadow-card transition hover:shadow-cardHover overflow-x-auto">

        <table className="min-w-full text-sm">

          <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-600">

            <tr>

              <th className="p-3 w-10">
                <input
                  type="checkbox"
                  aria-label="Select all users on this page"
                  checked={visibleUsers.length > 0 && visibleUsers.every((u) => selectedUsers.includes(u.id))}
                  onChange={(e) => toggleAll(e.target.checked)}
                />
              </th>

              <th className="p-3 text-left">Name</th>
              <th className="p-3 text-left">Email</th>
              <th className="p-3 text-left">Role</th>
              <th className="p-3 text-left">Online</th>
              <th className="p-3 text-left">Active</th>
              <th className="p-3 text-left">Verified</th>
              <th className="p-3 text-left">Verified By</th>
              <th className="p-3 text-left">Work Count</th>

              <th className="p-3 text-center w-56">
                Actions
              </th>

            </tr>

          </thead>

          <tbody>

            {visibleUsers.length === 0 && (
              <tr>
                <td
                  colSpan="10"
                  className="text-center py-10 text-gray-500"
                >
                  {baseUsers.length === 0 ? (
                    "No users found"
                  ) : (
                    <>
                      <span className="block">No users match the current tab and filters.</span>
                      <button type="button" onClick={clearFilters} className="mt-2 font-medium text-blue-700 hover:underline max-sm:min-h-11">
                        Clear filters
                      </button>
                    </>
                  )}
                </td>
              </tr>
            )}

            {visibleUsers.map((u) => (

              <tr
                key={u.id}
                className="border-t border-soft hover:bg-gray-50 transition"
              >

                <td className="p-3">
                  <input
                    type="checkbox"
                    disabled={u.user_type === "super_admin"}
                    checked={selectedUsers.includes(u.id)}
                    onChange={() => toggleUser(u.id)}
                  />
                </td>

                <td className="p-3">
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">
                      {String(u.full_name || "?").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?"}
                    </span>
                    <span>
                      <span className="block font-medium text-gray-900">{u.full_name}</span>
                      <span className="block text-xs text-gray-500">#{u.id}</span>
                    </span>
                  </span>
                </td>

                                <td className="p-3">
                  <button
                    onClick={() => setSelectedUserForModal(u)}
                    className="text-blue-600 hover:text-blue-800 hover:underline transition text-left max-sm:min-h-11 max-sm:min-w-11"
                  >
                    {u.email}
                  </button>
                </td>

                <td className="p-3">
                  <span className={`rounded-full px-2 py-1 text-xs font-medium capitalize ${
                    u.user_type === "landlord"
                      ? "bg-blue-100 text-blue-700"
                      : u.user_type === "agent"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-gray-100 text-gray-700"
                  }`}>
                    {u.user_type}
                  </span>
                </td>

                <td className="p-3">
                  <OnlineStatusBadge userId={u.id} />
                </td>

                <td className="p-3">

                  <span
                    className={`px-2 py-1 text-xs rounded-full
                      ${
                        u.is_active
                          ? "bg-green-100 text-green-700"
                          : "bg-gray-200 text-gray-600"
                      }`}
                  >
                    {u.is_active ? "Active" : "Inactive"}
                  </span>

                </td>

                <td className="p-3">

                  <span
                    className={`px-2 py-1 text-xs rounded-full
                      ${
                        u.identity_verified
                          ? "bg-green-100 text-green-700"
                          : "bg-yellow-100 text-yellow-700"
                      }`}
                  >
                    {u.identity_verified ? "Verified" : "Pending"}
                  </span>

                </td>

                <td className="p-3 text-gray-600">
                  {u.identity_verified_by_name || "-"}
                </td>

                <td className="p-3">
                  {u.credentials_verified_count ?? 0}
                </td>

                {/* ACTIONS */}

                <td className="p-3">

                  <div className="flex justify-center flex-wrap gap-2">

                    {!u.identity_verified &&
                      u.user_type !== "super_admin" && (
                        <button
                          onClick={() => openAccountAction(u, "verify")}
                          className="rounded-lg bg-green-600 px-2 py-1 text-xs text-white transition-colors hover:bg-green-700 max-sm:min-h-11 max-sm:min-w-11"
                        >
                          Verify
                        </button>
                      )}

                    {!["admin", "super_admin"].includes(
                      u.user_type
                    ) && (
                      <button
                        onClick={() => openAccountAction(u, "promote")}
                        className="rounded-lg bg-blue-600 px-2 py-1 text-xs text-white transition-colors hover:bg-blue-700 max-sm:min-h-11 max-sm:min-w-11"
                      >
                        Promote
                      </button>
                    )}

                    {u.user_type !== "super_admin" && u.is_active && (
                      <button
                        onClick={() => openAccountAction(u, "ban")}
                        className="rounded-lg bg-red-600 px-2 py-1 text-xs text-white transition-colors hover:bg-red-700 max-sm:min-h-11 max-sm:min-w-11"
                      >
                        Ban
                      </button>
                    )}

                    {!u.is_active && u.user_type !== "super_admin" && (
                      <button
                        onClick={() => openAccountAction(u, "unban")}
                        className="rounded-lg bg-blue-600 px-2 py-1 text-xs text-white transition-colors hover:bg-blue-700 max-sm:min-h-11 max-sm:min-w-11"
                      >
                        Unban
                      </button>
                    )}

                    {u.user_type !== "super_admin" && (
                      <button
                        onClick={() => openAccountAction(u, "delete")}
                        className="rounded-lg bg-gray-700 px-2 py-1 text-xs text-white transition-colors hover:bg-gray-800 max-sm:min-h-11 max-sm:min-w-11"
                      >
                        Delete
                      </button>
                    )}

                  </div>

                  {Array.isArray(u.account_operations) && u.account_operations.length > 0 && (
                    <div className="mt-2 space-y-1 text-xs text-gray-500">
                      {u.account_operations.slice(0, 2).map((operation) => (
                        <p
                          key={operation.id}
                          className="max-w-[180px] truncate"
                          title={operation.note || operation.event_type}
                        >
                          {String(operation.event_type || "").replace(/_/g, " ")} by{" "}
                          {operation.actor_name || "Super admin"}
                        </p>
                      ))}
                    </div>
                  )}

                </td>

              </tr>

            ))}

          </tbody>

        </table>

            </div>

      {/* PAGINATION */}
      {filteredUsers.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-600">
            Rows per page
            <select
              value={pageSize}
              onChange={(event) => setPageSize(Number(event.target.value))}
              className="input w-auto py-1.5"
              aria-label="Rows per page"
            >
              {[10, 25, 50].map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
          </label>
          <div className="min-w-0 flex-1">
            {totalPages > 1 ? (
              <PaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setPage}
                summary={`Showing ${pageStart + 1}–${pageStart + visibleUsers.length} of ${filteredUsers.length} users`}
              />
            ) : (
              <p className="text-sm text-gray-600">
                Showing {filteredUsers.length} of {filteredUsers.length} users
              </p>
            )}
          </div>
        </div>
      )}

            {/* USER DETAIL MODAL */}
      {selectedUserForModal && (
        createPortal(<div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setSelectedUserForModal(null)}
        >
          <div
            className="bg-white rounded-xl2 border border-soft shadow-card max-w-lg w-full mx-4 max-h-[85vh] overflow-y-auto animate-fadeIn"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-soft px-6 py-4">
              <h3 className="text-lg font-semibold text-gray-800">
                User Verification Details
              </h3>
              <button
                onClick={() => setSelectedUserForModal(null)}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none max-sm:min-h-11 max-sm:min-w-11"
              >
                &times;
              </button>
            </div>

            {/* Body */}
            <div className="px-6 py-4 space-y-5">

              {/* Basic Info */}
              <div className="space-y-2">
                <p className="text-sm text-gray-500">
                  <span className="font-medium text-gray-700">Name:</span>{" "}
                  {selectedUserForModal.full_name}
                </p>
                <p className="text-sm text-gray-500">
                  <span className="font-medium text-gray-700">Email:</span>{" "}
                  {selectedUserForModal.email}
                </p>
                <p className="text-sm text-gray-600">Account ID <span className="font-semibold">#{selectedUserForModal.id}</span></p>
                {selectedUserForModal.phone && <p className="text-sm text-gray-600">Phone {selectedUserForModal.phone}</p>}
                <p className="text-sm text-gray-500">
                  <span className="font-medium text-gray-700">Role:</span>{" "}
                  <span className="capitalize">{selectedUserForModal.user_type}</span>
                </p>
              </div>

              <hr className="border-soft" />

              {/* Completed Steps */}
              <div>
                <h4 className="text-sm font-semibold text-green-700 mb-3 flex items-center gap-2">
                  <span>✅</span> Completed Steps
                </h4>
                <div className="space-y-2 text-sm">
                  {selectedUserForModal.email_verified ? (
                    <div className="flex items-center gap-2 text-green-700">
                      <span>✅</span>
                      <span>Email verified</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-gray-400 line-through">
                      <span>⬜</span>
                      <span>Email verified</span>
                      <span className="text-xs text-gray-400 italic font-normal">— pending</span>
                    </div>
                  )}
                  {selectedUserForModal.phone_verified ? (
                    <div className="flex items-center gap-2 text-green-700">
                      <span>✅</span>
                      <span>Phone verified</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-gray-400 line-through">
                      <span>⬜</span>
                      <span>Phone verified</span>
                      <span className="text-xs text-gray-400 italic font-normal">— pending</span>
                    </div>
                  )}
                  {selectedUserForModal.passport_photo_url ? (
                    <div className="flex items-center gap-2 text-green-700">
                      <span>✅</span>
                      <span>Face photo captured</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-gray-400 line-through">
                      <span>⬜</span>
                      <span>Identity document uploaded</span>
                      <span className="text-xs text-gray-400 italic font-normal">— missing</span>
                    </div>
                  )}
                  {selectedUserForModal.nin || selectedUserForModal.international_passport_number ? (
                    <div className="flex items-center gap-2 text-green-700">
                      <span>✅</span>
                      <span>Identity number provided (NIN or Passport)</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-gray-400 line-through">
                      <span>⬜</span>
                      <span>Identity number provided (NIN or Passport)</span>
                      <span className="text-xs text-gray-400 italic font-normal">— missing</span>
                    </div>
                  )}
                  {selectedUserForModal.identity_verified ? (
                    <div className="flex items-center gap-2 text-green-700">
                      <span>✅</span>
                      <span>Identity verified by admin</span>
                      {selectedUserForModal.identity_verified_by_name && (
                        <span className="text-xs text-gray-500">— by {selectedUserForModal.identity_verified_by_name}</span>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-gray-400 line-through">
                      <span>⬜</span>
                      <span>Identity verified by admin</span>
                      <span className="text-xs text-gray-400 italic font-normal">— not yet reviewed</span>
                    </div>
                  )}
                </div>
              </div>

              <hr className="border-soft" />

              {/* Remaining Steps Required */}
              <div>
                <h4 className="text-sm font-semibold text-amber-700 mb-3 flex items-center gap-2">
                  <span>📋</span> Steps Still Required
                </h4>
                <div className="space-y-2 text-sm">
                  {!selectedUserForModal.email_verified && (
                    <div className="flex items-center gap-2 text-amber-700">
                      <span>❌</span>
                      <span>Verify email address</span>
                    </div>
                  )}
                  {!selectedUserForModal.phone_verified && (
                    <div className="flex items-center gap-2 text-amber-700">
                      <span>❌</span>
                      <span>Verify phone number</span>
                    </div>
                  )}
                  {!selectedUserForModal.passport_photo_url && (
                    <div className="flex items-center gap-2 text-amber-700">
                      <span>❌</span>
                      <span>Upload identity document (passport photo)</span>
                    </div>
                  )}
                  {!selectedUserForModal.nin && !selectedUserForModal.international_passport_number && (
                    <div className="flex items-center gap-2 text-amber-700">
                      <span>❌</span>
                      <span>Provide NIN or International Passport number</span>
                    </div>
                  )}
                  {selectedUserForModal.email_verified &&
                    selectedUserForModal.phone_verified &&
                    selectedUserForModal.passport_photo_url &&
                    (selectedUserForModal.nin || selectedUserForModal.international_passport_number) &&
                    !selectedUserForModal.identity_verified && (
                    <div className="flex items-center gap-2 text-amber-700">
                      <span>⏳</span>
                      <span>Awaiting admin identity verification review</span>
                    </div>
                  )}
                  {selectedUserForModal.identity_verified && (
                    <div className="flex items-center gap-2 text-green-700">
                      <span>✅</span>
                      <span>All required steps completed — user fully verified</span>
                    </div>
                  )}
                </div>
              </div>

              <hr className="border-soft" />

              {/* NIN Status (Optional — Currently Disabled) */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                  <span>ℹ️</span> NIN Verification
                </h4>
                <p className="text-xs text-gray-500 mb-2">
                  NIN verification is currently <span className="font-semibold text-gray-600">disabled</span> in the system.
                  It will become mandatory once enabled.
                </p>
                <div className="space-y-2 text-sm bg-gray-50 rounded-lg p-3 border border-soft">
                  <div className="flex items-center gap-2">
                    {selectedUserForModal.nin ? (
                      <span className="text-green-600">✅</span>
                    ) : (
                      <span className="text-gray-400">⬜</span>
                    )}
                    <span className="text-gray-600">
                      NIN number on record{selectedUserForModal.nin ? ":" : " — not provided"}
                    </span>
                    {selectedUserForModal.nin && (
                      <span className="text-xs text-gray-500 font-mono bg-white px-2 py-0.5 rounded border border-slate-200">
                        {selectedUserForModal.nin}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedUserForModal.nin_verified ? (
                      <span className="text-green-600">✅</span>
                    ) : (
                      <span className="text-gray-400">⬜</span>
                    )}
                    <span className="text-gray-600">
                      NIN verified by NIMC
                      {!selectedUserForModal.nin_verified && selectedUserForModal.nin
                        ? " — submitted but not yet verified"
                        : !selectedUserForModal.nin
                        ? " — not applicable (no NIN on record)"
                        : ""}
                    </span>
                  </div>
                </div>
              </div>

              <hr className="border-soft" />

              {/* Identity Verification Status */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 mb-2">
                  Admin Identity Review Status
                </h4>
                <div className="space-y-2">
                  <span
                    className={`inline-block px-3 py-1 text-xs font-medium rounded-full ${
                      selectedUserForModal.identity_verification_status === "verified"
                        ? "bg-green-100 text-green-700"
                        : selectedUserForModal.identity_verification_status === "pending"
                        ? "bg-yellow-100 text-yellow-700"
                        : selectedUserForModal.identity_verification_status === "revalidation_required"
                        ? "bg-amber-100 text-amber-800"
                        : selectedUserForModal.identity_verification_status === "rejected"
                        ? "bg-red-100 text-red-700"
                        : "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {getReviewStatusLabel(selectedUserForModal)}
                  </span>

                  <p className="text-sm text-gray-500 mt-1">
                    {selectedUserForModal.identity_verification_status === "not_submitted" || !selectedUserForModal.identity_verification_status
                      ? "User has not submitted identity documents for admin review."
                      : selectedUserForModal.identity_verification_status === "pending"
                      ? "User has submitted identity documents and is awaiting admin review."
                      : selectedUserForModal.identity_verification_status === "revalidation_required"
                      ? "A super administrator requested updated credentials from this user."
                      : selectedUserForModal.identity_verification_status === "rejected"
                      ? "Identity verification was rejected by an admin. The user may need to resubmit."
                      : selectedUserForModal.identity_verification_status === "verified"
                      ? "Identity review is complete. Email and phone verification have their own status."
                      : selectedUserForModal.identity_verification_status === "provider_pending" ? "The identity provider is still processing this verification." : "Refresh to load the current verification status."}
                  </p>

                  {selectedUserForModal.identity_verified_at && (
                    <p className="text-xs text-gray-400 mt-1">
                      Identity verified on: {new Date(selectedUserForModal.identity_verified_at).toLocaleString()}
                    </p>
                  )}
                </div>
              </div>

              {/* Approval Status */}
              {selectedUserForModal.approval_status && (
                <>
                  <hr className="border-soft" />
                  <div>
                    <h4 className="text-sm font-semibold text-gray-700 mb-2">
                      Account Approval Status
                    </h4>
                    <span
                      className={`inline-block px-3 py-1 text-xs font-medium rounded-full ${
                        selectedUserForModal.approval_status === "approved"
                          ? "bg-green-100 text-green-700"
                          : selectedUserForModal.approval_status === "rejected"
                          ? "bg-red-100 text-red-700"
                          : "bg-yellow-100 text-yellow-700"
                      }`}
                    >
                      {selectedUserForModal.approval_status.charAt(0).toUpperCase() + selectedUserForModal.approval_status.slice(1)}
                    </span>
                  </div>
                                </>
              )}

            </div>

            {/* Footer — verification actions */}
            <div className="space-y-2 border-t border-soft px-6 py-4">
              <button
                type="button"
                onClick={() => openRevalidationRequest(selectedUserForModal)}
                className="w-full rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 max-sm:min-h-11 max-sm:min-w-11"
              >
                Request Credential Revalidation
              </button>
              <button
                onClick={() => notifyUser(selectedUserForModal)}
                disabled={sendingNotification}
                className={`w-full flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium text-white transition-colors ${
                  sendingNotification
                    ? "bg-gray-400 cursor-not-allowed"
                    : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                {sendingNotification ? (
                  <>
                    <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Sending...
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                    </svg>
                    Notify User of Required Steps
                  </>
                )}
              </button>
              <p className="text-xs text-gray-400 text-center mt-2">
                Revalidation creates a tracked task; reminder only resends missing-step guidance.
              </p>
            </div>
          </div>
        </div>, document.body)
      )}

      {revalidationAction.open && (
        createPortal(<div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" aria-label="Credential revalidation request" className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl bg-white shadow-xl">
            <div className="border-b px-6 py-4 border-slate-200">
              <h3 className="text-lg font-bold text-gray-900">Request Credential Revalidation</h3>
              <p className="text-sm text-gray-500">{revalidationAction.user?.full_name} · {revalidationAction.user?.email}</p>
            </div>
            <div className="space-y-4 px-6 py-5">
              <fieldset>
                <legend className="text-sm font-semibold text-gray-800">Credentials required</legend>
                {!revalidationAction.user?.passport_photo_url && (
                  <p className="mt-1 text-xs text-amber-700">
                    This user has no live passport photo, so a new live photo is required.
                  </p>
                )}
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {[
                    ["nin", "NIN"],
                    ["international_passport", "International passport"],
                    ["live_photo", "New live passport photo"],
                  ].map(([value, label]) => (
                    <label key={value} className="flex items-center gap-2 rounded-lg border p-3 text-sm border-slate-200">
                      <input
                        type="checkbox"
                        checked={revalidationAction.fields.includes(value)}
                        onChange={() => toggleRevalidationField(value)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block text-sm font-medium text-gray-700">
                Reason
                <textarea
                  value={revalidationAction.reason}
                  onChange={(event) => setRevalidationAction((previous) => ({ ...previous, reason: event.target.value, error: "" }))}
                  className="input mt-1 min-h-[90px]"
                  placeholder="Explain exactly why these credentials must be provided again"
                />
              </label>
              <label className="block text-sm font-medium text-gray-700">
                Additional instructions
                <textarea
                  value={revalidationAction.instructions}
                  onChange={(event) => setRevalidationAction((previous) => ({ ...previous, instructions: event.target.value }))}
                  className="input mt-1 min-h-[70px]"
                />
              </label>
              <label className="block text-sm font-medium text-gray-700">
                Due date (optional)
                <input
                  type="date"
                  value={revalidationAction.due_at}
                  min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
                  onChange={(event) => setRevalidationAction((previous) => ({ ...previous, due_at: event.target.value }))}
                  className="input mt-1"
                />
              </label>
              {revalidationAction.error && <p className="text-sm text-red-600">{revalidationAction.error}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t px-6 py-4 border-slate-200">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setRevalidationAction((previous) => ({ ...previous, open: false }))}
                disabled={revalidationAction.submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={submitRevalidationRequest}
                disabled={revalidationAction.submitting}
              >
                {revalidationAction.submitting ? "Sending..." : "Create Revalidation Request"}
              </button>
            </div>
          </div>
        </div>, document.body)
      )}

      {accountAction.open && (
        createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" aria-label="Account review" className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-xl">
            <div className="border-b border-soft px-6 py-4">
              <h3 className="text-lg font-semibold text-gray-900">
                {accountAction.action === "bulk_promote" ? "Promote selected users to admin" : accountAction.action === "promote" ? "Promote user to admin" : accountAction.action === "verify" ? "Review identity approval" : accountAction.action === "bulk_verify" ? "Verify selected users" : accountAction.action === "bulk_ban"
                  ? "Ban selected users"
                  : accountAction.action === "ban"
                  ? "Ban user"
                  : accountAction.action === "delete"
                  ? "Delete user"
                  : "Unban user"}
              </h3>
              <p className="mt-1 text-sm text-gray-500">
                {accountAction.action === "bulk_promote" ? `${selectedUsers.length} selected accounts will receive admin access. Explain the approved appointment below.` : accountAction.action === "bulk_verify" ? `${selectedUsers.length} selected users will be checked and verified. Explain your review decision below.` : accountAction.action === "bulk_ban"
                  ? `${selectedUsers.length} selected user${selectedUsers.length === 1 ? "" : "s"} will be banned.`
                  : `${accountAction.user?.full_name || "This user"} (${accountAction.user?.email || "no email"})`}
              </p>
            </div>

            <div className="space-y-3 px-6 py-4">
              <label className="block text-sm font-medium text-gray-700">
                {["verify", "bulk_verify"].includes(accountAction.action) ? "Approval note (required)" : accountAction.action === "unban" ? "Admin note" : "Reason"}
              </label>
              {accountAction.action === "verify" && (!accountAction.user?.passport_photo_url || !(accountAction.user?.nin || accountAction.user?.international_passport_number)) && <div role="status" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p>Incomplete verification: { !accountAction.user?.passport_photo_url ? "a live face photo is missing." : "a NIN or passport number is missing." } The user must complete this in Profile. An approval note cannot replace the missing evidence.</p><button type="button" className="min-h-11 font-semibold underline" onClick={() => { const person=accountAction.user; const reason=accountAction.reason; closeAccountAction(); openRevalidationRequest(person); setRevalidationAction(previous=>({...previous,reason})); }}>Request missing verification steps</button></div>}
              <textarea
                aria-label={["verify", "bulk_verify"].includes(accountAction.action) ? "Approval note" : "Decision reason"}
                maxLength={2000}
                value={accountAction.reason}
                onChange={(event) => {
                  setAccountActionError("");
                  setAccountAction((prev) => ({
                    ...prev,
                    reason: event.target.value,
                  }));
                }}
                rows={4}
                placeholder={
                  accountAction.action === "unban"
                    ? "Optional note for the account history"
                    : "Explain why this action is needed"
                }
                className="w-full rounded-lg border border-soft px-3 py-2 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />

              {accountAction.action !== "unban" && (
                <p className="text-xs text-gray-500">
                  This reason is saved in the user account history for audit review.
                </p>
              )}

              {accountActionError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {accountActionError}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-3 border-t border-soft px-6 py-4">
              <button
                type="button"
                onClick={closeAccountAction}
                className="rounded-lg border border-soft px-4 py-2 text-sm text-gray-700 transition hover:bg-gray-50 max-sm:min-h-11 max-sm:min-w-11"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitAccountAction}
                disabled={accountActionBusy || (accountAction.action !== "unban" && !accountAction.reason.trim())}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors ${
                  accountAction.action === "delete" || accountAction.action === "ban" || accountAction.action === "bulk_ban"
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                {accountActionBusy ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>, document.body)
      )}

    </div>
  );
};

export default UsersTab;
