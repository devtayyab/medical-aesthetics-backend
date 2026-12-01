import React, { useState } from"react";
import { Edit2, Save, X, Search, UserX, Phone } from "lucide-react";
import type { User, Clinic } from"@/types";
import { adminAPI } from "@/services/api";
import toast from "react-hot-toast";

const formatLastLogin = (value: string | undefined | null, isGreek: boolean) => {
 if (!value) return isGreek ? 'Ποτέ' : 'Never';
 const date = new Date(value);
 if (isNaN(date.getTime())) return isGreek ? 'Ποτέ' : 'Never';
 return date.toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
};

interface AccessControlProps {
 users: User[];
 clinics: Clinic[];
 onUpdateUser: (id: string, data: { role?: string; monthlyTarget?: number; assignedClinicIds?: string[] }) => Promise<any> | void;
 onToggleStatus: (id: string) => void;
 onCreateUser?: (data: any) => Promise<any> | void;
}

export const AccessControl: React.FC<AccessControlProps> = ({
 users,
 clinics,
 onUpdateUser,
 onToggleStatus,
 onCreateUser,
}) => {
  const [isGreek] = useState(
    () => typeof window !== 'undefined' && localStorage.getItem('preferredLang') === 'el'
  );
 const [activeTab, setActiveTab] = useState("All");
 const [searchQuery, setSearchQuery] = useState("");
 const [showInactive, setShowInactive] = useState(false);
 const [isCreating, setIsCreating] = useState(false);
 const [createForm, setCreateForm] = useState({
 firstName:"",
 lastName:"",
 email:"",
 password:"",
 phone:"",
 role:"doctor",
 clinicId:"",
 assignedClinicIds: [] as string[],
 });
 const [editingUser, setEditingUser] = useState<User | null>(null);
 const [editForm, setEditForm] = useState<{
 role: string;
 monthlyTarget: string;
 assignedClinicIds: string[];
 }>({
 role:"",
 monthlyTarget:"",
 assignedClinicIds: [],
 });
 const [isChangingPassword, setIsChangingPassword] = useState(false);
 const [newPassword, setNewPassword] = useState('');
 const [confirmPassword, setConfirmPassword] = useState('');

 const handleEditClick = (user: User) => {
 setEditingUser(user);
 setEditForm({
 role: user.role,
 monthlyTarget: user.monthlyTarget ? user.monthlyTarget.toString() :"",
 assignedClinicIds: (user.assignedClinics && user.assignedClinics.length > 0) ? user.assignedClinics.map(c => c.id) : (user.assignedClinicId ? [user.assignedClinicId] : []), 
 });
 };

 const handleCloseEdit = () => {
  setEditingUser(null);
  setIsChangingPassword(false);
  setNewPassword('');
  setConfirmPassword('');
  };

  const handleChangePassword = async () => {
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match!");
      return;
    }
    // Same rule as registration and password reset (item 69).
    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    try {
      await adminAPI.changeUserPassword(editingUser!.id, { password: newPassword });
      toast.success("Password changed successfully!");
      setIsChangingPassword(false);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to change password.");
    }
  };

 const [isSavingEdit, setIsSavingEdit] = useState(false);

 const handleSaveEdit = async () => {
 if (!editingUser || isSavingEdit) return;
 setIsSavingEdit(true);
 try {
 await onUpdateUser(editingUser.id, {
 role: editForm.role,
 monthlyTarget: editForm.role ==="salesperson" && editForm.monthlyTarget ? Number(editForm.monthlyTarget) : undefined,
 assignedClinicIds: Array.from(new Set(editForm.assignedClinicIds.filter(Boolean))),
 });
 handleCloseEdit();
 } catch (err) {
 console.error("Failed to update user:", err);
 } finally {
 setIsSavingEdit(false);
 }
 };

 const toggleClinicSelection = (clinicId: string) => {
 setEditForm(prev => ({
 ...prev,
 assignedClinicIds: prev.assignedClinicIds.includes(clinicId)
 ? prev.assignedClinicIds.filter(id => id !== clinicId)
 : [...prev.assignedClinicIds, clinicId]
 }));
 };

 const [isSubmitting, setIsSubmitting] = useState(false);

 const handleCreateSubmit = async (e: React.FormEvent) => {
 e.preventDefault();
 if (onCreateUser) {
 setIsSubmitting(true);
 try {
 const submitData: any = { ...createForm };
 if (!submitData.password) delete submitData.password;
 // Send multi-clinic Staff Mapping IDs for all clinic-mapped roles
 if (['clinic_owner', 'doctor', 'secretariat', 'manager', 'salesperson'].includes(createForm.role)) {
 const uniqueIds = Array.from(new Set(createForm.assignedClinicIds.filter(Boolean)));
 submitData.assignedClinicIds = uniqueIds;
 submitData.clinicId = uniqueIds[0] || "";
 } else {
 delete submitData.assignedClinicIds;
 }
 await onCreateUser(submitData);
 setIsCreating(false);
 setCreateForm({
 firstName:"",
 lastName:"",
 email:"",
 password:"",
 phone:"",
 role:"doctor",
 clinicId:"",
 assignedClinicIds: [],
 });
 } catch (err) {
 // Keep modal open so the user can fix the details (e.g. duplicate email)
 console.error("Failed to create user:", err);
 } finally {
 setIsSubmitting(false);
 }
 }
 };

 const tabs = [
 { name:"All", roles: [] },
 { name:"Client", roles: ["client"] },
 { name:"Clinic Owner", roles: ["clinic_owner"] },
 { name:"Doctor", roles: ["doctor"] },
 { name:"Sales", roles: ["salesperson"] },
 { name:"Admin & Staff", roles: ["SUPER_ADMIN","admin","manager","secretariat"] },
 ];

 const filteredUsers = Array.isArray(users) ? users.filter(user => {
  const tabObj = tabs.find(t => t.name === activeTab);
  const matchesTab = activeTab === "All" || (tabObj && tabObj.roles.includes(user.role));
  const q = searchQuery.trim().toLowerCase();
  // Phone: digits only on both sides, so "694 123" finds "+30 694-123..." and 0030/+30 do not matter.
  const qDigits = q.replace(/D/g, "").replace(/^(00)?30(?=d{3})/, "");
  const phoneDigits = String(user.phone || "").replace(/D/g, "");
  const matchesSearch = !q ||
  `${user.firstName} ${user.lastName}`.toLowerCase().includes(q) ||
  `${user.lastName} ${user.firstName}`.toLowerCase().includes(q) ||
  (user.email || "").toLowerCase().includes(q) ||
  (qDigits.length >= 3 && /^[ds+()-.]+$/.test(q) && phoneDigits.includes(qDigits));
  const matchesStatus = showInactive ? user.isActive === false : true;
  return matchesTab && matchesSearch && matchesStatus;
 }) : [];

 return (
 <div className="flex flex-col gap-4">
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
 <div className="flex bg-gray-100 p-1 rounded-lg">
 {tabs.map((tab) => (
 <button
 key={tab.name}
 onClick={() => setActiveTab(tab.name)}
 className={`px-4 py-2 text-sm font-medium rounded-md transition-colors ${activeTab === tab.name
 ?"bg-white text-gray-900 shadow-sm"
 :"text-gray-500 hover:text-gray-900"
 }`}
 >
 {tab.name}
 </button>
 ))}
 </div>

 {onCreateUser && (
 <button
 onClick={() => setIsCreating(true)}
 className="flex items-center gap-2 px-4 py-2 bg-[#CBFF38] text-[#0B1120] font-bold rounded-xl hover:bg-[#b0f020] shadow-md transition-all shrink-0"
 >
 + New User
 </button>
 )}
 </div>

 {/* Search Bar + Inactive Toggle */}
  <div className="flex gap-3 items-center">
    <div className="relative flex-1">
      <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
      <input
        type="text"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder={isGreek ? "Αναζήτηση με όνομα, email ή τηλέφωνο..." : "Search by name, email or phone number..."}
        className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#CBFF38] focus:border-transparent shadow-sm transition-all"
      />
      {searchQuery && (
        <button
          onClick={() => setSearchQuery("")}
          className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 transition-colors"
        >
          <X size={14} />
        </button>
      )}
    </div>

    {/* Inactive users toggle */}
    <button
      onClick={() => setShowInactive(v => !v)}
      title={showInactive ? "Showing inactive users — click to show all" : "Click to show inactive users only"}
      className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold border transition-all shrink-0 ${
        showInactive
          ? "bg-red-500 text-white border-red-500 shadow-md"
          : "bg-white text-gray-500 border-gray-200 hover:border-red-300 hover:text-red-500"
      }`}
    >
      <UserX size={15} />
      {showInactive ? "Inactive Only" : "Show Inactive"}
      {showInactive && (
        <span className="ml-1 bg-white/20 text-white text-[11px] font-bold px-1.5 py-0.5 rounded-full">
          {users.filter(u => !u.isActive).length}
        </span>
      )}
    </button>
  </div>

 <div className="bg-white rounded-xl shadow overflow-hidden">
 <div className="overflow-x-auto">
 <table className="min-w-full divide-y divide-gray-200">
 <thead className="bg-gray-50">
 <tr>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">User</th>
 <th className="hidden md:table-cell px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{isGreek ? 'Τηλέφωνο' : 'Phone Number'}</th>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Role</th>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Clinics</th>
 <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Sales Target</th>
 <th className="hidden lg:table-cell px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{isGreek ? 'Τελευταία σύνδεση' : 'Last Login'}</th>
 <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
 <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
 </tr>
 </thead>
 <tbody className="bg-white divide-y divide-gray-200">
 {filteredUsers.length === 0 ? (
 <tr>
 <td colSpan={8} className="px-6 py-8 text-center text-gray-500">
 No users found in this category.
 </td>
 </tr>
 ) : filteredUsers.map((user) => (
 <tr key={user.id} className="hover:bg-gray-50">
 <td className="px-6 py-4 whitespace-nowrap">
 <div className="text-sm font-medium text-gray-900">{user.firstName} {user.lastName}</div>
 <div className="text-sm text-gray-500">{user.email}</div>
 {/* Small screens have no phone column: the number sits under the email. */}
 {user.phone && (
 <a href={`tel:${user.phone}`} className="md:hidden mt-0.5 inline-flex items-center gap-1 text-sm text-gray-700">
 <Phone className="w-3 h-3" /> {user.phone}
 </a>
 )}
 </td>
 <td className="hidden md:table-cell px-6 py-4 whitespace-nowrap text-sm text-gray-700">
 {user.phone ? <a href={`tel:${user.phone}`} className="hover:underline">{user.phone}</a> : <span className="text-gray-400">-</span>}
 </td>
 <td className="px-6 py-4 whitespace-nowrap">
 <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-blue-100 text-blue-800 uppercase">
 {user.role.replace('_', ' ')}
 </span>
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
 {user.assignedClinics?.length
 ? (
 <div className="flex flex-col gap-1">
 {user.assignedClinics.map(c => (
 <span key={c.id} className="text-xs bg-gray-100 px-2 py-0.5 rounded text-gray-700">
 {c.name}
 </span>
 ))}
 </div>
 )
 : <span className="text-gray-400">None</span>
 }
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
 {user.role === 'salesperson' && user.monthlyTarget ? `€${user.monthlyTarget}` : '-'}
 </td>
 <td className="hidden lg:table-cell px-6 py-4 whitespace-nowrap text-sm text-gray-500">
 {formatLastLogin(user.lastLoginAt, isGreek)}
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-right">
 <button
 onClick={() => onToggleStatus(user.id)}
 className={`px-3 py-1 rounded-full text-xs font-medium ${user.isActive ?"bg-green-100 text-green-800" :"bg-red-100 text-red-800"}`}
 >
 {user.isActive ? (isGreek ?"Ενεργός · Απενεργοποίηση" :"Active · Deactivate") : (isGreek ?"Ανενεργός · Ενεργοποίηση" :"Inactive · Reactivate")}
 </button>
 </td>
 <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
 <button onClick={() => handleEditClick(user)} className="text-indigo-600 hover:text-indigo-900 transition-colors">
 <Edit2 className="w-4 h-4" />
 </button>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 </div>

 {/* Edit Modal */}
 {editingUser && (
 <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[10000]">
 <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
 <div className="flex justify-between items-center mb-6">
 <h3 className="text-lg font-bold">Edit User Permissions</h3>
 <button onClick={handleCloseEdit} className="text-gray-400 hover:text-gray-600">
 <X className="w-5 h-5" />
 </button>
 </div>

 <div className="space-y-4">
 <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
 <div className="font-semibold text-gray-900 break-words">{editingUser.firstName} {editingUser.lastName}</div>
 <div className="text-gray-600 break-all">{editingUser.email}</div>
 <div className="mt-1 flex items-center gap-1.5 text-gray-800">
 <Phone className="w-3.5 h-3.5 text-gray-500" />
 <span className="text-gray-500">{isGreek ? 'Τηλέφωνο:' : 'Phone Number:'}</span>
 {editingUser.phone
 ? <a href={`tel:${editingUser.phone}`} className="font-medium hover:underline">{editingUser.phone}</a>
 : <span className="text-gray-400">{isGreek ? 'Δεν υπάρχει' : 'Not available'}</span>}
 </div>
 <div className="mt-1 text-gray-600">
 <span className="text-gray-500">{isGreek ? 'Τελευταία σύνδεση:' : 'Last Login:'}</span> {formatLastLogin(editingUser.lastLoginAt, isGreek)}
 </div>
 </div>
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">Role</label>
 <select
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-blue-500"
 value={editForm.role}
 onChange={e => setEditForm(prev => ({ ...prev, role: e.target.value }))}
 >
 <option value="client">{isGreek ? 'Πελάτης' : 'Client'}</option>
 <option value="admin">Admin</option>
 <option value="SUPER_ADMIN">Super Admin</option>
 <option value="clinic_owner">{isGreek ? 'Ιδιοκτήτης Κλινικής' : 'Clinic Owner'}</option>
 <option value="doctor">{isGreek ? 'Γιατρός' : 'Doctor'}</option>
 <option value="secretariat">{isGreek ? 'Γραμματεία' : 'Secretariat'}</option>
 <option value="salesperson">{isGreek ? 'Πωλητής' : 'Salesperson'}</option>
 <option value="manager">Manager</option>
 </select>
 </div>

 {editForm.role === 'salesperson' && (
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">Monthly Sales Target (€)</label>
 <input
 type="number"
 min="0"
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-blue-500"
 placeholder="e.g. 5000"
 value={editForm.monthlyTarget}
 onChange={e => setEditForm(prev => ({ ...prev, monthlyTarget: e.target.value }))}
 />
 </div>
 )}

 {['clinic_owner', 'doctor', 'secretariat', 'salesperson', 'manager'].includes(editForm.role) && (
  <div>
  <label className="block text-sm font-medium text-gray-700 mb-2">Assigned Clinics (Staff Mapping)</label>
  <div className="space-y-2 border border-gray-200 rounded-lg p-3 max-h-48 overflow-y-auto bg-gray-50">
  {clinics?.map((clinic) => (
  <label key={clinic.id} className="flex items-center gap-2 text-sm cursor-pointer">
  <input
  type="checkbox"
  className="rounded text-blue-500 focus:ring-blue-500"
  checked={editForm.assignedClinicIds.includes(clinic.id)}
  onChange={() => toggleClinicSelection(clinic.id)}
  />
  {clinic.name}
  </label>
  ))}
  {(!clinics || clinics.length === 0) && (
  <p className="text-sm text-gray-500">No clinics available.</p>
  )}
  </div>
  </div>
  )}

  {isChangingPassword ? (
    <div className="space-y-4 border p-4 rounded-lg bg-gray-50 mt-4">
      <h4 className="font-bold text-sm">Change Password</h4>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">New Password</label>
        <input
          type="password"
          className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-blue-500"
          value={newPassword}
          onChange={e => setNewPassword(e.target.value)}
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Confirm Password</label>
        <input
          type="password"
          className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-blue-500"
          value={confirmPassword}
          onChange={e => setConfirmPassword(e.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2 mt-2">
        <button type="button" onClick={() => { setIsChangingPassword(false); setNewPassword(''); setConfirmPassword(''); }} className="text-sm px-3 py-1.5 text-gray-600 hover:bg-gray-200 rounded font-medium transition-colors">Cancel</button>
        <button type="button" onClick={handleChangePassword} className="text-sm px-3 py-1.5 bg-[#CBFF38] text-[#0B1120] font-bold rounded hover:bg-[#b5e632] transition-colors">Update Password</button>
      </div>
    </div>
  ) : (
    <div className="mt-4 border-t pt-4">
      <button type="button" onClick={() => setIsChangingPassword(true)} className="text-blue-600 hover:text-blue-800 text-sm font-medium underline">
        Change Password for this user
      </button>
    </div>
  )}

  <div className="pt-4 flex justify-end gap-3 border-t mt-6">
 <button
 onClick={handleCloseEdit}
 className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
 >
 Cancel
 </button>
 <button
 onClick={handleSaveEdit}
 disabled={isSavingEdit}
 className="flex items-center gap-2 px-4 py-2 bg-[#0B1120] text-white rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50"
 >
 <Save className="w-4 h-4" /> {isSavingEdit ? "Saving..." : "Save Changes"}
 </button>
 </div>
 </div>
 </div>
 </div>
 )}

 {/* Create Modal */}
 {isCreating && (
 <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[10000]">
 <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
 <div className="flex justify-between items-center mb-6">
 <h3 className="text-lg font-bold">Create New User</h3>
 <button onClick={() => setIsCreating(false)} className="text-gray-400 hover:text-gray-600">
 <X className="w-5 h-5" />
 </button>
 </div>

 <form onSubmit={handleCreateSubmit} className="space-y-4" autoComplete="off">
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">First Name</label>
 <input
 type="text"
 required
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-[#CBFF38]"
 value={createForm.firstName}
 onChange={e => setCreateForm(prev => ({ ...prev, firstName: e.target.value }))}
 />
 </div>
 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">Last Name</label>
 <input
 type="text"
 required
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-[#CBFF38]"
 value={createForm.lastName}
 onChange={e => setCreateForm(prev => ({ ...prev, lastName: e.target.value }))}
 />
 </div>
 </div>

 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
 <input
 type="email"
 required
 name="new-user-email"
 autoComplete="off"
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-[#CBFF38]"
 value={createForm.email}
 onChange={e => setCreateForm(prev => ({ ...prev, email: e.target.value }))}
 />
 </div>

 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">Password (optional)</label>
 <input
 type="password"
 name="new-user-password"
 autoComplete="new-password"
 minLength={8}
 placeholder="Leave empty to email a set-password link"
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-[#CBFF38]"
 value={createForm.password}
 onChange={e => setCreateForm(prev => ({ ...prev, password: e.target.value }))}
 />
 </div>

 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">
 {createForm.role === 'client' ? (isGreek ? 'Κινητό τηλέφωνο *' : 'Mobile Phone *') : 'Phone (Optional)'}
 </label>
 <input
 type="tel"
 required={createForm.role === 'client'}
 minLength={createForm.role === 'client' ? 8 : undefined}
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-[#CBFF38]"
 value={createForm.phone}
 onChange={e => setCreateForm(prev => ({ ...prev, phone: e.target.value }))}
 />
 </div>

 <div>
 <label className="block text-sm font-medium text-gray-700 mb-1">Role</label>
 <select
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-[#CBFF38]"
 value={createForm.role}
 onChange={e => setCreateForm(prev => ({ ...prev, role: e.target.value }))}
 >
 <option value="client">Client</option>
 <option value="admin">Admin</option>
 <option value="SUPER_ADMIN">Super Admin</option>
 <option value="clinic_owner">Clinic Owner</option>
 <option value="doctor">Doctor</option>
 <option value="secretariat">Secretariat</option>
 <option value="salesperson">Salesperson</option>
 <option value="manager">Manager</option>
 </select>
 </div>

 {/* Clinic selection: depends on role */}
 {clinics?.length > 0 && createForm.role !== 'client' && createForm.role !== 'SUPER_ADMIN' && createForm.role !== 'admin' && (
 <div>
 {['clinic_owner', 'doctor', 'secretariat', 'manager', 'salesperson'].includes(createForm.role) ? (
 <>
 <label className="block text-sm font-medium text-gray-700 mb-1">
              {createForm.role === "clinic_owner" ? "Assign Clinics (Owner of)" : "Assign Clinics (Staff Mapping)"}
            </label>
 <div className="space-y-2 border border-gray-200 rounded-lg p-3 max-h-40 overflow-y-auto bg-gray-50">
 {clinics.map(c => (
 <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
 <input
 type="checkbox"
 className="rounded text-blue-500 focus:ring-blue-500"
 checked={createForm.assignedClinicIds.includes(c.id)}
 onChange={() => setCreateForm(prev => ({
 ...prev,
 assignedClinicIds: prev.assignedClinicIds.includes(c.id)
 ? prev.assignedClinicIds.filter(id => id !== c.id)
 : [...prev.assignedClinicIds, c.id]
 }))}
 />
 {c.name}
 </label>
 ))}
 </div>
 </>
 ) : (
 <>
 <label className="block text-sm font-medium text-gray-700 mb-1">Assigned Clinic (Optional)</label>
 <select
 className="w-full border border-gray-300 rounded-lg p-2 outline-none focus:ring-2 focus:ring-[#CBFF38]"
 value={createForm.clinicId}
 onChange={e => setCreateForm(prev => ({ ...prev, clinicId: e.target.value }))}
 >
 <option value="">-- No Clinic / External --</option>
 {clinics.map(c => (
 <option key={c.id} value={c.id}>{c.name}</option>
 ))}
 </select>
 </>
 )}
 </div>
 )}

 <div className="pt-4 flex justify-end gap-3 border-t">
 <button
 type="button"
 onClick={() => setIsCreating(false)}
 className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
 >
 Cancel
 </button>
 <button
 type="submit"
 disabled={isSubmitting}
 className="flex items-center gap-2 px-4 py-2 bg-[#CBFF38] text-[#0B1120] font-bold rounded-lg hover:bg-[#b0f020] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
 >
 {isSubmitting ?"Creating..." :"Create User"}
 </button>
 </div>
 </form>
 </div>
 </div>
 )}
 </div>
 );
};

