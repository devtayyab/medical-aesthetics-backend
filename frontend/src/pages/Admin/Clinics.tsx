import React, { useEffect, useState, useRef } from "react";
import { confirmDialog } from "@/components/molecules/ConfirmDialog";
import { useDispatch, useSelector } from "react-redux";
import {
  Building2, Edit2, Plus, Search, MapPin,
  Clock, CheckCircle2, XCircle, Save, X, Trash2, Eye, Check
} from "lucide-react";
import { fetchAdminClinics, createAdminClinic, updateAdminClinic, fetchUsers } from "@/store/slices/adminSlice";
import { adminAPI } from "@/services/api";
import clinicApi from "@/services/api/clinicApi";
import type { RootState, AppDispatch } from "@/store";
import type { Clinic } from "@/types";
import ImageUpload from "@/components/atoms/ImageUpload";
import { PhoneInput } from "@/components/atoms/PhoneInput/PhoneInput";
import toast from "react-hot-toast";

import { getImageUrl } from "@/utils/imageUrl";

const TIMEZONE_OPTIONS = (() => {
  const list = (() => {
    try {
      if (typeof Intl !== 'undefined' && (Intl as any).supportedValuesOf) {
        return (Intl as any).supportedValuesOf('timeZone') as string[];
      }
    } catch (e) {
      console.error("Failed to get supported timezones from Intl", e);
    }
    return [
      "Europe/Athens",
      "Europe/Berlin",
      "Europe/Dublin",
      "Europe/London",
      "Europe/Madrid",
      "Europe/Paris",
      "Europe/Rome",
      "Asia/Karachi",
      "America/New_York",
      "America/Chicago",
      "America/Denver",
      "America/Los_Angeles",
      "UTC"
    ];
  })();

  const options = list.map(tz => {
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        timeZoneName: 'longOffset',
      });
      const parts = formatter.formatToParts(new Date());
      const offsetPart = parts.find(p => p.type === 'timeZoneName');
      let offset = offsetPart ? offsetPart.value : '';
      offset = offset.replace('GMT', 'UTC');

      return {
        value: tz,
        label: offset ? `${offset} - ${tz}` : tz,
        offsetMin: (() => {
          if (!offset) return 0;
          const match = offset.match(/UTC([+-])(\d+)(?::(\d+))?/);
          if (match) {
            const sign = match[1] === '+' ? 1 : -1;
            const hours = parseInt(match[2], 10);
            const mins = match[3] ? parseInt(match[3], 10) : 0;
            return sign * (hours * 60 + mins);
          }
          return 0;
        })()
      };
    } catch (e) {
      return { value: tz, label: tz, offsetMin: 0 };
    }
  });

  // Sort by offset minutes, then by value (alphabetical)
  options.sort((a, b) => {
    if (a.offsetMin !== b.offsetMin) {
      return a.offsetMin - b.offsetMin;
    }
    return a.value.localeCompare(b.value);
  });

  return options;
})();

export const Clinics: React.FC = () => {
  const [isGreek, setIsGreek] = useState(
    () => typeof window !== 'undefined' && localStorage.getItem('preferredLang') === 'el'
  );

  useEffect(() => {
    const handleLang = () => {
      setIsGreek(localStorage.getItem('preferredLang') === 'el');
    };
    window.addEventListener('storage', handleLang);
    window.addEventListener('languagechange', handleLang);
    return () => {
      window.removeEventListener('storage', handleLang);
      window.removeEventListener('languagechange', handleLang);
    };
  }, []);

  const dispatch = useDispatch<AppDispatch>();
  const { clinics, isLoading, error, users } = useSelector((state: RootState) => state.admin);
  const [searchTerm, setSearchTerm] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingClinic, setEditingClinic] = useState<Clinic | null>(null);
  const [activeTab, setActiveTab] = useState<"profile" | "hours" | "staff" | "blocked" | "services" | "bank">("profile");
  const [blockedSlots, setBlockedSlots] = useState<any[]>([]);
  const [clinicServices, setClinicServices] = useState<any[]>([]);
  const [serviceSearch, setServiceSearch] = useState("");
  const [inlineEditServiceId, setInlineEditServiceId] = useState<string | null>(null);
  const [inlinePriceDraft, setInlinePriceDraft] = useState<string>("");
  const [inlineSavingId, setInlineSavingId] = useState<string | null>(null);
  const [isAddingService, setIsAddingService] = useState(false);
  const [editingService, setEditingService] = useState<any | null>(null);
  const emptyServiceForm = {
    name: "",
    category: "",
    categoryId: "",
    treatmentId: "",
    price: "" as string | number,
    durationMinutes: 45,
    shortDescription: "",
    fullDescription: "",
    imageUrl: ""
  };
  const [serviceForm, setServiceForm] = useState(emptyServiceForm);
  // Therapy Catalog (same categories and therapies as everywhere else)
  const [catalogCategories, setCatalogCategories] = useState<any[]>([]);
  const [catalogTreatments, setCatalogTreatments] = useState<any[]>([]);

  useEffect(() => {
    if (!isAddingService || catalogCategories.length > 0) return;
    clinicApi.services.getCategories()
      .then((cats) => setCatalogCategories(Array.isArray(cats) ? cats : []))
      .catch((err) => console.error("Failed to load therapy categories", err));
  }, [isAddingService, catalogCategories.length]);

  useEffect(() => {
    if (!serviceForm.categoryId) {
      setCatalogTreatments([]);
      return;
    }
    clinicApi.services.getTreatmentsByCategory(serviceForm.categoryId)
      .then((ts) => setCatalogTreatments(Array.isArray(ts) ? ts : []))
      .catch((err) => console.error("Failed to load therapies", err));
  }, [serviceForm.categoryId]);
  const [isBlocking, setIsBlocking] = useState(false);
  const [editingBlockedSlot, setEditingBlockedSlot] = useState<any | null>(null);
  const [blockForm, setBlockForm] = useState({
    startTime: "",
    endTime: "",
    reason: ""
  });

  const [ownerSearch, setOwnerSearch] = useState("");
  const [showOwnerDropdown, setShowOwnerDropdown] = useState(false);

  // Form State
  const [formData, setFormData] = useState<Partial<Clinic>>({
    name: "",
    description: "",
    address: {
      street: "",
      city: "",
      state: "",
      zipCode: "",
      country: "",
    },
    phone: "",
    email: "",
    website: "",
    latitude: 0,
    longitude: 0,
    isActive: true,
    ownerId: "",
    ownerIds: [],
    bankIban: "",
    bankAccountHolder: "",
    bankName: "",
    bankBic: "",
    timezone: "Europe/Athens",
    slotIntervalMinutes: 30,
    treatmentRooms: 1,
  });

  const ownerSearchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ownerSearchRef.current && !ownerSearchRef.current.contains(e.target as Node)) {
        setShowOwnerDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    dispatch(fetchAdminClinics());
    dispatch(fetchUsers());
  }, [dispatch]);

  const fetchClinicBlockedSlots = async (clinicId: string) => {
    try {
      const res = await adminAPI.getBlockedSlots(clinicId);
      setBlockedSlots(res.data);
    } catch (err) {
      console.error("Failed to fetch blocked slots", err);
    }
  };

  const fetchClinicServices = async (clinicId: string) => {
    try {
      const res = await adminAPI.getClinicServices(clinicId);
      const list = Array.isArray(res.data) ? res.data : (res.data as any)?.data;
      setClinicServices(Array.isArray(list) ? list : []);
    } catch (err: any) {
      // Never show "No services yet" for a failed request: say that loading failed.
      console.error("Failed to fetch clinic services", err);
      setClinicServices([]);
      toast.error(err?.response?.data?.message || (isGreek ? "Η φόρτωση των υπηρεσιών απέτυχε." : "Failed to load the clinic's services."));
    }
  };

  useEffect(() => {
    if (editingClinic) {
      if (activeTab === 'blocked') fetchClinicBlockedSlots(editingClinic.id);
      if (activeTab === 'services') fetchClinicServices(editingClinic.id);
    }
  }, [editingClinic, activeTab]);

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClinic) return;
    const parsedPrice = parseFloat(String(serviceForm.price));
    const parsedDuration = parseInt(String(serviceForm.durationMinutes), 10);
    if (!(Number.isFinite(parsedPrice) && parsedPrice > 0)) {
      toast.error(isGreek ? "Ορίστε τιμή μεγαλύτερη από €0." : "Please set a price greater than €0.");
      return;
    }
    if (!(Number.isFinite(parsedDuration) && parsedDuration >= 5)) {
      toast.error(isGreek ? "Ορίστε έγκυρη διάρκεια (τουλάχιστον 5 λεπτά)." : "Please set a valid duration (at least 5 minutes).");
      return;
    }
    if (!serviceForm.treatmentId && !serviceForm.name.trim()) {
      toast.error(isGreek ? "Επιλέξτε θεραπεία από τον κατάλογο." : "Please choose a therapy from the catalog.");
      return;
    }
    const { categoryId, ...rest } = serviceForm;
    const payload: any = {
      ...rest,
      price: parsedPrice,
      durationMinutes: parsedDuration,
      clinicId: editingClinic.id,
    };
    if (!payload.treatmentId) delete payload.treatmentId;
    try {
      if (editingService) {
        // Send price and duration, plus only the catalog texts the admin really changed:
        // sending unchanged name/description would put the shared therapy back to "pending".
        const original = {
          name: editingService.treatment?.name || editingService.name || "",
          shortDescription: editingService.treatment?.shortDescription || editingService.description || "",
          imageUrl: editingService.imageUrl || editingService.treatment?.imageUrl || "",
        };
        const updatePayload: any = {
          clinicId: editingClinic.id,
          price: parsedPrice,
          durationMinutes: parsedDuration,
        };
        (["name", "shortDescription", "imageUrl"] as const).forEach((key) => {
          if ((serviceForm[key] || "") !== original[key]) updatePayload[key] = serviceForm[key];
        });
        await adminAPI.updateClinicService(editingService.id, updatePayload);
        toast.success(isGreek ? "Η υπηρεσία ενημερώθηκε." : "Service updated.");
      } else {
        await adminAPI.createClinicService(payload);
        toast.success(isGreek ? "Η υπηρεσία προστέθηκε." : "Service created.");
      }
      setIsAddingService(false);
      setEditingService(null);
      setServiceForm(emptyServiceForm);
      fetchClinicServices(editingClinic.id);
    } catch (err: any) {
      console.error("Failed to save service", err);
      toast.error(err?.response?.data?.message || (isGreek ? "Η αποθήκευση απέτυχε." : "Failed to save service."));
    }
  };

  const handleQuickPriceSave = async (service: any) => {
    if (!editingClinic) return;
    const parsedPrice = parseFloat(inlinePriceDraft);
    if (!(Number.isFinite(parsedPrice) && parsedPrice > 0)) {
      toast.error(isGreek ? "Ορίστε τιμή μεγαλύτερη από €0." : "Please set a price greater than €0.");
      return;
    }
    setInlineSavingId(service.id);
    try {
      await adminAPI.updateClinicService(service.id, {
        clinicId: editingClinic.id,
        price: parsedPrice,
      });
      toast.success(isGreek ? "Η τιμή ενημερώθηκε." : "Price updated.");
      setInlineEditServiceId(null);
      setInlinePriceDraft("");
      fetchClinicServices(editingClinic.id);
    } catch (err: any) {
      console.error("Failed to update price", err);
      toast.error(err?.response?.data?.message || (isGreek ? "Η ενημέρωση τιμής απέτυχε." : "Failed to update price."));
    } finally {
      setInlineSavingId(null);
    }
  };

  const handleEditService = (service: any) => {
    setInlineEditServiceId(null);
    setEditingService(service);
    setServiceForm({
      name: service.treatment?.name || service.name || "",
      category: service.treatment?.category || service.category || "",
      categoryId: service.treatment?.categoryId || "",
      treatmentId: service.treatmentId || service.treatment?.id || "",
      price: Number(service.price) > 0 ? String(Number(service.price)) : "",
      durationMinutes: service.durationMinutes || 30,
      shortDescription: service.treatment?.shortDescription || service.description || "",
      fullDescription: service.treatment?.fullDescription || "",
      imageUrl: service.imageUrl || service.treatment?.imageUrl || ""
    });
    setIsAddingService(true);
  };

  const handleUnblockSlot = async (slotId: string) => {
    if (!(await confirmDialog({ message: "Are you sure you want to remove this block?", danger: true }))) return;
    try {
      await adminAPI.unblockSlot(slotId);
      if (editingClinic) fetchClinicBlockedSlots(editingClinic.id);
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to unblock slot");
      console.error("Failed to unblock slot", err);
    }
  };

  const handleEditBlockedSlot = (slot: any) => {
    setEditingBlockedSlot(slot);
    setBlockForm({
      startTime: new Date(slot.startTime).toISOString().slice(0, 16),
      endTime: new Date(slot.endTime).toISOString().slice(0, 16),
      reason: slot.reason || ""
    });
    setIsBlocking(true);
  };

  const handleBlockSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClinic) return;
    try {
      if (editingBlockedSlot) {
        await (adminAPI as any).updateBlockedSlot(editingBlockedSlot.id, {
          ...blockForm,
          clinicId: editingClinic.id
        });
      } else {
        await (adminAPI as any).blockSlot({
          ...blockForm,
          clinicId: editingClinic.id
        });
      }
      setIsBlocking(false);
      setEditingBlockedSlot(null);
      setBlockForm({ startTime: "", endTime: "", reason: "" });
      fetchClinicBlockedSlots(editingClinic.id);
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed to process block request");
      console.error("Failed to block slot", err);
    }
  };

  const handleOpenModal = (clinic?: Clinic) => {
    // Start clean so another clinic's services / half-filled service form never show here.
    setClinicServices([]);
    setServiceSearch("");
    setInlineEditServiceId(null);
    setInlinePriceDraft("");
    setIsAddingService(false);
    setEditingService(null);
    setServiceForm(emptyServiceForm);
    if (clinic) {
      setEditingClinic(clinic);
      setActiveTab("profile");
      setFormData({
        ...clinic,
        timezone: clinic.timezone || "Europe/Athens",
        slotIntervalMinutes: Number((clinic as any).slotIntervalMinutes) || 30,
        treatmentRooms: Number((clinic as any).treatmentRooms) || 1,
        ownerIds: clinic.owners?.map(o => o.id) || (clinic.ownerId ? [clinic.ownerId] : []),
        businessHours: clinic.businessHours || {
          monday: { open: "09:00", close: "18:00", isOpen: true },
          tuesday: { open: "09:00", close: "18:00", isOpen: true },
          wednesday: { open: "09:00", close: "18:00", isOpen: true },
          thursday: { open: "09:00", close: "18:00", isOpen: true },
          friday: { open: "09:00", close: "18:00", isOpen: true },
          saturday: { open: "09:00", close: "18:00", isOpen: false },
          sunday: { open: "09:00", close: "18:00", isOpen: false },
        }
      });
    } else {
      setEditingClinic(null);
      setActiveTab("profile");
      setFormData({
        name: "",
        description: "",
        photoUrl: "",
        images: [],
        address: { street: "", city: "", state: "", zipCode: "", country: "" },
        phone: "",
        email: "",
        website: "",
        latitude: 0,
        longitude: 0,
        isActive: true,
        ownerId: "",
        ownerIds: [],
        bankIban: "",
        bankAccountHolder: "",
        bankName: "",
        bankBic: "",
        timezone: "Europe/Athens",
        slotIntervalMinutes: 30,
        treatmentRooms: 1,
        businessHours: {
          monday: { open: "09:00", close: "18:00", isOpen: true },
          tuesday: { open: "09:00", close: "18:00", isOpen: true },
          wednesday: { open: "09:00", close: "18:00", isOpen: true },
          thursday: { open: "09:00", close: "18:00", isOpen: true },
          friday: { open: "09:00", close: "18:00", isOpen: true },
          saturday: { open: "09:00", close: "18:00", isOpen: false },
          sunday: { open: "09:00", close: "18:00", isOpen: false },
        }
      });
    }
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingClinic(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Guard against Enter/submit inside the Services or Blocked Slots sub-editors silently discarding price edits.
    if (activeTab === 'services') {
      if (isAddingService) {
        await handleSaveService(e);
      }
      return;
    }
    if (activeTab === 'blocked') {
      if (isBlocking) {
        await handleBlockSlot(e);
      }
      return;
    }
    if (activeTab === 'staff') {
      return;
    }
    const currentOwnerIds = formData.ownerIds && formData.ownerIds.length > 0
      ? formData.ownerIds
      : (formData.ownerId ? [formData.ownerId] : []);
    if (currentOwnerIds.length === 0) {
      toast.error("Please select at least one clinic owner before saving.");
      return;
    }
    // Relations are managed on their own tabs/endpoints: never send them with the clinic profile.
    const { services: _services, owners: _owners, owner: _owner, appointments: _appointments, staff: _staff, ...profileData } = formData as any;
    const submissionData = {
      ...profileData,
      ownerIds: currentOwnerIds,
      ownerId: currentOwnerIds[0] || formData.ownerId || "",
    };
    setSaving(true);
    try {
      if (editingClinic) {
        await dispatch(updateAdminClinic({ id: editingClinic.id, data: submissionData })).unwrap();
      } else {
        await dispatch(createAdminClinic(submissionData)).unwrap();
      }
      handleCloseModal();
      toast.success(editingClinic ? "Clinic updated" : "Clinic created");
    } catch (err: any) {
      toast.error(typeof err === "string" ? err : err?.message || "Failed to save clinic");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (clinic: Clinic) => {
    if (await confirmDialog({ message: `Are you sure you want to ${clinic.isActive ? 'deactivate' : 'activate'} ${clinic.name}?` })) {
      dispatch(updateAdminClinic({
        id: clinic.id,
        data: { isActive: !clinic.isActive }
      }));
    }
  };

  const filteredClinics = clinics.filter(c =>
    c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    c.address?.city?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{isGreek ? 'Διαχείριση Κλινικών' : 'Clinics Management'}</h2>
          <p className="text-gray-500">{isGreek ? 'Διαχείριση κλινικών, προφίλ και κατάστασης' : 'Manage all clinics, their profiles, and status'}</p>
        </div>
        <button
          onClick={() => handleOpenModal()}
          className="flex items-center gap-2 px-4 py-2 bg-[#CBFF38] text-[#0B1120] font-bold rounded-xl hover:bg-[#b0f020] transition-colors shadow-md"
        >
          <Plus className="w-5 h-5" /> {isGreek ? 'Προσθήκη Κλινικής' : 'Add New Clinic'}
        </button>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 border-b border-gray-100">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
            <input
              type="text"
              placeholder="Search by name or city..."
              className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none transition-all"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Clinic Profile</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Location</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Owner</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {isLoading && (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-gray-500">Loading clinics...</td>
                </tr>
              )}
              {!isLoading && filteredClinics.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-gray-500">No clinics found.</td>
                </tr>
              )}
              {filteredClinics.map((clinic) => (
                <tr key={clinic.id} onClick={() => handleOpenModal(clinic)} className="hover:bg-gray-50 transition-colors cursor-pointer">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center text-gray-400">
                        {clinic.photoUrl ? (
                          <img src={clinic.photoUrl} alt="" className="w-full h-full object-cover rounded-lg" />
                        ) : (
                          <Building2 className="w-6 h-6" />
                        )}
                      </div>
                      <div>
                        <div className="text-sm font-bold text-gray-900">{clinic.name}</div>
                        <div className="text-xs text-gray-500 truncate max-w-[200px]">{clinic.email || "No email"}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-1.5 text-sm text-gray-600">
                      <MapPin className="w-4 h-4 text-gray-400" />
                      <span>{clinic.address?.city}, {clinic.address?.country}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {clinic.owners && clinic.owners.length > 0 ? (
                      <div className="space-y-1">
                        {clinic.owners.map(owner => (
                          <div key={owner.id} className="text-sm font-medium text-gray-900">
                            {owner.firstName} {owner.lastName}
                          </div>
                        ))}
                        {clinic.owners.length > 1 && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#CBFF38]/20 text-[#0B1120]">
                            {clinic.owners.length} Owners
                          </span>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="text-sm text-gray-900">{clinic.owner?.firstName} {clinic.owner?.lastName}</div>
                        <div className="text-xs text-gray-500">{clinic.ownerId}</div>
                      </>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <button
                      onClick={(e) => { e.stopPropagation(); handleToggleStatus(clinic); }}
                      className={`px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full transition-all hover:scale-105 active:scale-95 ${clinic.isActive ? "bg-green-100 text-green-800 hover:bg-green-200" : "bg-red-100 text-red-800 hover:bg-red-200"
                        }`}
                      title="Click to toggle status"
                    >
                      {clinic.isActive ? "Active" : "Inactive"}
                    </button>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <button
                      onClick={() => handleOpenModal(clinic)}
                      className="text-indigo-600 hover:text-indigo-900 p-2 hover:bg-indigo-50 rounded-lg transition-colors"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal for Create/Edit */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-[10000]">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl p-0 max-h-[90vh] overflow-hidden flex flex-col">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50">
              <div>
                <h3 className="text-xl font-bold text-gray-900">{editingClinic ? "Edit Clinic" : "Create New Clinic"}</h3>
                <p className="text-sm text-gray-500">{editingClinic ? editingClinic.name : "Fill in details"}</p>
              </div>
              <button
                onClick={handleCloseModal}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-200 rounded-lg transition-all"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {editingClinic && (
              <div className="px-6 pt-2 bg-white border-b border-gray-100 flex gap-6 overflow-x-auto shrink-0">
                {(["profile", "hours", "staff", "blocked", "services", "bank"] as const).map(tab => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`py-3 text-sm font-bold border-b-2 -mb-px transition-all whitespace-nowrap ${activeTab === tab
                      ? "border-[#CBFF38] text-[#0B1120]"
                      : "border-transparent text-gray-500 hover:text-gray-700"
                      }`}
                  >
                    {tab.charAt(0).toUpperCase() + tab.slice(1)}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 md:p-6 space-y-8">
              {activeTab === 'profile' && (
                <>
                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <h4 className="font-bold text-gray-900 border-l-4 border-[#CBFF38] pl-3">General Information</h4>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-gray-500">Status:</span>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, isActive: !formData.isActive })}
                          className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${formData.isActive
                            ? "bg-green-100 text-green-700 hover:bg-green-200"
                            : "bg-red-100 text-red-700 hover:bg-red-200"
                            }`}
                        >
                          {formData.isActive ? "Active" : "Inactive"}
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="space-y-4 md:col-span-1">
                        <div className="space-y-1">
                          <label className="text-sm font-medium text-gray-700">Clinic Name *</label>
                          <input
                            type="text" required
                            className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                            value={formData.name}
                            onChange={e => setFormData({ ...formData, name: e.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-sm font-medium text-gray-700">{isGreek ? 'Ειδικότητα κλινικής / ιατρού' : 'Clinic / Doctor Specialty'}</label>
                          <input
                            type="text" maxLength={120}
                            placeholder={isGreek ? 'π.χ. Πλαστικός Χειρουργός' : 'e.g. Plastic Surgeon'}
                            className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                            value={(formData as any).specialty || ''}
                            onChange={e => setFormData({ ...formData, specialty: e.target.value } as any)}
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium text-gray-700">Clinic Logo / Main Photo</label>
                          <ImageUpload
                            value={formData.photoUrl || ""}
                            onChange={url => setFormData({ ...formData, photoUrl: url })}
                          />
                        </div>
                      </div>
                      <div className="space-y-4 md:col-span-2">
                        <label className="text-sm font-medium text-gray-700 block">Gallery Images</label>

                        <div>
                          <ImageUpload
                            label="Upload to Gallery"
                            onChange={url => {
                              if (url) {
                                const currentImages = formData.images || [];
                                setFormData({ ...formData, images: [...currentImages, url] });
                              }
                            }}
                          />
                        </div>

                        <div>
                          <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block mb-2">Gallery Preview ({formData.images?.length || 0})</label>
                          {formData.images && formData.images.length > 0 ? (
                            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3 p-3 bg-gray-50 border border-gray-200 rounded-2xl max-h-48 overflow-y-auto">
                              {formData.images.map((imgUrl, idx) => (
                                <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-gray-200 group bg-white">
                                  <img
                                    src={getImageUrl(imgUrl)}
                                    alt={`Gallery image ${idx + 1}`}
                                    className="w-full h-full object-contain"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const currentImages = formData.images || [];
                                      setFormData({ ...formData, images: currentImages.filter((_, i) => i !== idx) });
                                    }}
                                    className="absolute top-1 right-1 p-1 bg-black/60 hover:bg-red-500 rounded-full text-white transition-colors opacity-0 group-hover:opacity-100"
                                    title="Remove image"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="p-6 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded-2xl uppercase font-bold tracking-wider">
                              No images in gallery yet
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <h4 className="font-bold text-gray-900 border-l-4 border-[#CBFF38] pl-3">Owner Information</h4>
                      <button
                        type="button"
                        onClick={() => window.location.href = '/admin/users'}
                        className="text-xs text-indigo-600 font-bold hover:underline flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Create New Owner
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2 col-span-1 md:col-span-2">
                        <label className="text-sm font-medium text-gray-700 block">Clinic Owners *</label>

                        {/* Selected Owners Tags/Chips */}
                        <div className="flex flex-wrap gap-2 mb-2">
                          {((formData.ownerIds && formData.ownerIds.length > 0)
                            ? formData.ownerIds
                            : (formData.ownerId ? [formData.ownerId] : [])
                          ).map(ownerId => {
                            const owner = users.find(u => u.id === ownerId);
                            if (!owner) return null;
                            return (
                              <div
                                key={owner.id}
                                className="flex items-center gap-2 bg-[#0B1120] text-white px-3 py-1.5 rounded-xl text-sm font-semibold shadow-md animate-in zoom-in-95 duration-200"
                              >
                                <span className="w-5 h-5 rounded-full bg-[#CBFF38] text-[#0B1120] flex items-center justify-center text-[10px] font-bold">
                                  {owner.firstName?.[0]?.toUpperCase()}{owner.lastName?.[0]?.toUpperCase()}
                                </span>
                                <span>{owner.firstName} {owner.lastName}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const currentOwnerIds = formData.ownerIds && formData.ownerIds.length > 0
                                      ? formData.ownerIds
                                      : (formData.ownerId ? [formData.ownerId] : []);
                                    const updatedOwnerIds = currentOwnerIds.filter(id => id !== owner.id);
                                    setFormData({
                                      ...formData,
                                      ownerIds: updatedOwnerIds,
                                      ownerId: updatedOwnerIds[0] || ""
                                    });
                                  }}
                                  className="text-gray-400 hover:text-[#CBFF38] transition-colors ml-1"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            );
                          })}
                          {(!formData.ownerIds || formData.ownerIds.length === 0) && !formData.ownerId && (
                            <span className="text-xs text-gray-400 font-bold uppercase tracking-wider py-1.5">No owners selected yet. Please search and add below.</span>
                          )}
                        </div>

                        {/* Search & Add Owners Input */}
                        <div ref={ownerSearchRef} className="relative">
                          <div className="relative">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                            <input
                              type="text"
                              placeholder="Search clinic owners by name or email..."
                              className="w-full pl-10 pr-4 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none bg-white text-sm"
                              value={ownerSearch}
                              onChange={e => {
                                setOwnerSearch(e.target.value);
                                setShowOwnerDropdown(true);
                              }}
                              onFocus={() => {
                                dispatch(fetchUsers());
                                setShowOwnerDropdown(true);
                              }}
                            />
                          </div>

                          {showOwnerDropdown && (
                            <div className="absolute left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl max-h-60 overflow-y-auto z-40">
                              {users
                                .filter(u => u.role === 'clinic_owner')
                                .filter(u => {
                                  const currentIds = formData.ownerIds && formData.ownerIds.length > 0
                                    ? formData.ownerIds
                                    : (formData.ownerId ? [formData.ownerId] : []);
                                  return !currentIds.includes(u.id);
                                })
                                .filter(u => {
                                  const fullName = `${u.firstName} ${u.lastName} ${u.email}`.toLowerCase();
                                  return fullName.includes(ownerSearch.toLowerCase());
                                })
                                .map(owner => (
                                  <button
                                    key={owner.id}
                                    type="button"
                                    onClick={() => {
                                      const currentIds = formData.ownerIds && formData.ownerIds.length > 0
                                        ? formData.ownerIds
                                        : (formData.ownerId ? [formData.ownerId] : []);
                                      const newIds = [...currentIds, owner.id];
                                      setFormData({
                                        ...formData,
                                        ownerIds: newIds,
                                        ownerId: newIds[0] || ""
                                      });
                                      setOwnerSearch("");
                                      setShowOwnerDropdown(false);
                                    }}
                                    className="w-full text-left px-4 py-2.5 hover:bg-[#CBFF38]/10 flex items-center justify-between transition-colors border-b last:border-0 border-gray-100"
                                  >
                                    <div>
                                      <div className="text-sm font-bold text-gray-900">{owner.firstName} {owner.lastName}</div>
                                      <div className="text-xs text-gray-500">{owner.email}</div>
                                    </div>
                                    <Plus className="w-4 h-4 text-gray-400" />
                                  </button>
                                ))
                              }
                              {users
                                .filter(u => u.role === 'clinic_owner')
                                .filter(u => {
                                  const currentIds = formData.ownerIds && formData.ownerIds.length > 0
                                    ? formData.ownerIds
                                    : (formData.ownerId ? [formData.ownerId] : []);
                                  return !currentIds.includes(u.id);
                                })
                                .filter(u => {
                                  const fullName = `${u.firstName} ${u.lastName} ${u.email}`.toLowerCase();
                                  return fullName.includes(ownerSearch.toLowerCase());
                                }).length === 0 && (
                                  <div className="p-4 text-center text-xs text-gray-400 uppercase font-bold tracking-wider">
                                    No matching owners found
                                  </div>
                                )
                              }
                            </div>
                          )}
                        </div>

                        {users.filter(u => u.role === 'clinic_owner').length === 0 && (
                          <p className="text-[10px] text-red-500 font-bold mt-1">
                            No users with"Clinic Owner" role found. Please create one first.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="font-bold text-gray-900 border-l-4 border-[#CBFF38] pl-3">Contact & Address</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Email</label>
                        <input
                          type="email"
                          className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                          value={formData.email || ""}
                          onChange={e => setFormData({ ...formData, email: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <PhoneInput
                          label="Phone"
                          value={formData.phone || ""}
                          onChange={(val) => setFormData({ ...formData, phone: val })}
                          defaultCountry="GR"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Website</label>
                        <input
                          type="text"
                          className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                          value={formData.website || ""}
                          onChange={e => setFormData({ ...formData, website: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Street</label>
                        <input
                          type="text"
                          className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                          value={formData.address?.street || ""}
                          onChange={e => setFormData({ ...formData, address: { ...(formData.address || { street: "", city: "", state: "", zipCode: "", country: "" }), street: e.target.value } })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">City</label>
                        <input
                          type="text"
                          className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                          value={formData.address?.city || ""}
                          onChange={e => setFormData({ ...formData, address: { ...(formData.address || { street: "", city: "", state: "", zipCode: "", country: "" }), city: e.target.value } })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">State</label>
                        <input
                          type="text"
                          className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                          value={formData.address?.state || ""}
                          onChange={e => setFormData({ ...formData, address: { ...(formData.address || { street: "", city: "", state: "", zipCode: "", country: "" }), state: e.target.value } })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Zip Code</label>
                        <input
                          type="text"
                          className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                          value={formData.address?.zipCode || ""}
                          onChange={e => setFormData({ ...formData, address: { ...(formData.address || { street: "", city: "", state: "", zipCode: "", country: "" }), zipCode: e.target.value } })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-sm font-medium text-gray-700">Country</label>
                        <input
                          type="text"
                          className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                          value={formData.address?.country || ""}
                          onChange={e => setFormData({ ...formData, address: { ...(formData.address || { street: "", city: "", state: "", zipCode: "", country: "" }), country: e.target.value } })}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className="text-sm font-medium text-gray-700">Lat</label>
                          <input type="number" step="any" className="w-full p-2.5 border border-gray-200 rounded-xl" value={formData.latitude ?? 0} onChange={e => setFormData({ ...formData, latitude: Number(e.target.value) })} />
                        </div>
                        <div className="space-y-1">
                          <label className="text-sm font-medium text-gray-700">Long</label>
                          <input type="number" step="any" className="w-full p-2.5 border border-gray-200 rounded-xl" value={formData.longitude ?? 0} onChange={e => setFormData({ ...formData, longitude: Number(e.target.value) })} />
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'hours' && (
                <div className="space-y-6">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 bg-gray-50 rounded-2xl border border-gray-100">
                    <div>
                      <h4 className="font-bold text-gray-900">Clinic Timezone</h4>
                      <p className="text-xs text-gray-500">Select local timezone for appointments scheduling</p>
                    </div>
                    <div className="w-full md:w-80">
                      <select
                        className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none bg-white font-medium text-gray-700"
                        value={formData.timezone || ""}
                        onChange={e => setFormData({ ...formData, timezone: e.target.value })}
                      >
                        <option value="">Select Timezone</option>
                        {TIMEZONE_OPTIONS.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="flex flex-col justify-between gap-2 p-4 bg-gray-50 rounded-2xl border border-gray-100">
                      <div>
                        <h4 className="font-bold text-gray-900">{isGreek ? 'Διάστημα ραντεβού (λεπτά)' : 'Time Slot Interval'}</h4>
                        <p className="text-xs text-gray-500">
                          {isGreek ? 'π.χ. 15 λεπτά εμφανίζει ώρες 17:30, 17:45, 18:00' : 'e.g. 15 min shows slots at 17:30, 17:45, 18:00'}
                        </p>
                      </div>
                      <select
                        className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none bg-white font-medium text-gray-700"
                        value={Number((formData as any).slotIntervalMinutes) || 30}
                        onChange={e => setFormData({ ...formData, slotIntervalMinutes: Number(e.target.value) } as any)}
                      >
                        <option value={15}>15 {isGreek ? 'λεπτά' : 'minutes'}</option>
                        <option value={20}>20 {isGreek ? 'λεπτά' : 'minutes'}</option>
                        <option value={30}>30 {isGreek ? 'λεπτά (Προεπιλογή)' : 'minutes (Default)'}</option>
                        <option value={45}>45 {isGreek ? 'λεπτά' : 'minutes'}</option>
                        <option value={60}>60 {isGreek ? 'λεπτά' : 'minutes'}</option>
                      </select>
                    </div>

                    <div className="flex flex-col justify-between gap-2 p-4 bg-gray-50 rounded-2xl border border-gray-100">
                      <div>
                        <h4 className="font-bold text-gray-900">{isGreek ? 'Αίθουσες θεραπείας' : 'Treatment Rooms'}</h4>
                        <p className="text-xs text-gray-500">
                          {isGreek ? 'Μέγιστος αριθμός ταυτόχρονων ραντεβού' : 'Max simultaneous appointments allowed'}
                        </p>
                      </div>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none bg-white font-medium text-gray-700"
                        value={Number((formData as any).treatmentRooms) || 1}
                        onChange={e => setFormData({ ...formData, treatmentRooms: Math.max(1, Number(e.target.value) || 1) } as any)}
                      />
                    </div>
                  </div>

                  <h4 className="font-bold text-gray-900 border-l-4 border-[#CBFF38] pl-3">Business Hours</h4>
                  <div className="grid gap-4">
                    {["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map(day => (
                      <div key={day} className="flex flex-wrap items-center gap-4 p-4 bg-gray-50 rounded-2xl border border-gray-100">
                        <div className="w-20 md:w-28 capitalize font-bold text-gray-700">{day}</div>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={formData.businessHours?.[day]?.isOpen || false}
                            onChange={e => setFormData({
                              ...formData,
                              businessHours: {
                                ...formData.businessHours,
                                [day]: { ...formData.businessHours?.[day], isOpen: e.target.checked }
                              }
                            })}
                          />
                          <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#CBFF38]"></div>
                          <span className="ml-3 text-sm font-medium text-gray-600">{formData.businessHours?.[day]?.isOpen ? 'Open' : 'Closed'}</span>
                        </label>
                        {formData.businessHours?.[day]?.isOpen && (
                          <div className="flex flex-wrap items-center gap-2 ml-auto">
                            <input
                              type="time"
                              className="p-2 border rounded-lg text-sm outline-none focus:ring-1 focus:ring-[#CBFF38]"
                              value={formData.businessHours?.[day]?.open || "09:00"}
                              onChange={e => setFormData({
                                ...formData,
                                businessHours: {
                                  ...formData.businessHours,
                                  [day]: { ...formData.businessHours?.[day], open: e.target.value }
                                }
                              })}
                            />
                            <span className="text-gray-400">-</span>
                            <input
                              type="time"
                              className="p-2 border rounded-lg text-sm outline-none focus:ring-1 focus:ring-[#CBFF38]"
                              value={formData.businessHours?.[day]?.close || "18:00"}
                              onChange={e => setFormData({
                                ...formData,
                                businessHours: {
                                  ...formData.businessHours,
                                  [day]: { ...formData.businessHours?.[day], close: e.target.value }
                                }
                              })}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'services' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap justify-between items-center gap-3">
                    <div>
                      <h4 className="font-bold text-gray-900 text-lg">Clinic Services</h4>
                      <p className="text-sm text-gray-500">Add or manage services offered at this location</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingService(!isAddingService);
                        if (!isAddingService) {
                          setEditingService(null);
                          setServiceForm(emptyServiceForm);
                        }
                      }}
                      className="px-4 py-2 bg-[#CBFF38] text-[#0B1120] font-bold rounded-xl flex items-center gap-2 hover:shadow-lg transition-all"
                    >
                      {isAddingService ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                      {isAddingService ? "Cancel" : "Add Service"}
                    </button>
                  </div>

                  {isAddingService && (
                    <div className="bg-gray-50 rounded-2xl p-6 border border-gray-200 shadow-inner space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-4">
                          <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Service Name</label>
                            <input
                              type="text" required
                              className="w-full p-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none transition-all"
                              value={serviceForm.name}
                              onChange={e => setServiceForm({ ...serviceForm, name: e.target.value })}
                              placeholder="e.g. Lip Filler"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1">
                              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Price (€)</label>
                              <input
                                type="number" step="0.01" min="0.01" required
                                className="w-full p-2.5 bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-[#CBFF38]"
                                placeholder="0.00"
                                value={serviceForm.price}
                                onChange={e => setServiceForm({ ...serviceForm, price: e.target.value })}
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Duration (min)</label>
                              <input
                                type="number" required min={5} step={5}
                                className="w-full p-2.5 bg-white border border-gray-200 rounded-xl outline-none"
                                value={serviceForm.durationMinutes}
                                onChange={e => setServiceForm({ ...serviceForm, durationMinutes: Number(e.target.value) })}
                              />
                              <div className="flex flex-wrap gap-1 pt-1">
                                {[15, 30, 45, 60, 75, 90, 120].map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => setServiceForm({ ...serviceForm, durationMinutes: m })}
                                    className={`px-2 py-0.5 text-[10px] font-bold rounded-md border transition-colors ${
                                      Number(serviceForm.durationMinutes) === m
                                        ? 'bg-black text-[#CBFF38] border-black'
                                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                                    }`}
                                  >
                                    {m}m
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="space-y-4">
                          <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">{isGreek ? 'Κατηγορία' : 'Category'}</label>
                            <select
                              className="w-full p-2.5 bg-white border border-gray-200 rounded-xl outline-none"
                              value={serviceForm.categoryId}
                              disabled={!!editingService}
                              onChange={e => {
                                const cat = catalogCategories.find((c: any) => c.id === e.target.value);
                                setServiceForm({ ...serviceForm, categoryId: e.target.value, category: cat?.name || "", treatmentId: "", name: "" });
                              }}
                            >
                              <option value="">{isGreek ? 'Επιλέξτε κατηγορία...' : 'Select category...'}</option>
                              {serviceForm.categoryId && !catalogCategories.some((c: any) => c.id === serviceForm.categoryId) && (
                                <option value={serviceForm.categoryId}>{serviceForm.category}</option>
                              )}
                              {catalogCategories.map((cat: any) => (
                                <option key={cat.id} value={cat.id}>{cat.name}</option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">{isGreek ? 'Θεραπεία (Κατάλογος)' : 'Therapy (Catalog)'}</label>
                            <select
                              className="w-full p-2.5 bg-white border border-gray-200 rounded-xl outline-none"
                              value={serviceForm.treatmentId}
                              disabled={!!editingService || !serviceForm.categoryId}
                              onChange={e => {
                                const t = catalogTreatments.find((x: any) => x.id === e.target.value);
                                setServiceForm({ ...serviceForm, treatmentId: e.target.value, name: t?.name || "" });
                              }}
                            >
                              <option value="">{serviceForm.categoryId ? (isGreek ? 'Επιλέξτε θεραπεία...' : 'Choose therapy...') : (isGreek ? 'Πρώτα επιλέξτε κατηγορία' : 'Select a category first')}</option>
                              {serviceForm.treatmentId && !catalogTreatments.some((t: any) => t.id === serviceForm.treatmentId) && (
                                <option value={serviceForm.treatmentId}>{serviceForm.name}</option>
                              )}
                              {catalogTreatments.map((t: any) => (
                                <option key={t.id} value={t.id}>{t.name}</option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Image URL</label>
                            <input
                              type="text"
                              className="w-full p-2.5 bg-white border border-gray-200 rounded-xl outline-none"
                              value={serviceForm.imageUrl}
                              onChange={e => setServiceForm({ ...serviceForm, imageUrl: e.target.value })}
                              placeholder="https://..."
                            />
                            <p className="text-[9px] text-gray-400 mt-1 leading-tight">
                              <span className="font-bold text-gray-500">Recommended Size:</span> 800 x 400 pixels (16:9 Aspect Ratio). <span className="font-bold text-gray-500">Max Size:</span> 200-500KB.
                            </p>
                          </div>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Short Description</label>
                        <textarea
                          className="w-full p-2.5 bg-white border border-gray-200 rounded-xl outline-none h-20 resize-none"
                          value={serviceForm.shortDescription}
                          onChange={e => setServiceForm({ ...serviceForm, shortDescription: e.target.value })}
                        ></textarea>
                      </div>
                      <div className="flex justify-end pt-2">
                        <button
                          type="button"
                          onClick={handleSaveService}
                          className="px-8 py-2.5 bg-[#0B1120] text-white font-bold rounded-xl hover:bg-black transition-all shadow-lg flex items-center gap-2"
                        >
                          <Save className="w-4 h-4" /> {editingService ? "Update Service" : "Create Service"}
                        </button>
                      </div>
                    </div>
                  )}

                  {!isAddingService && (
                    <div className="space-y-4">
                      {clinicServices.length > 0 && (
                        <div className="relative max-w-sm">
                          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={serviceSearch}
                            onChange={(e) => setServiceSearch(e.target.value)}
                            placeholder={isGreek ? "Αναζήτηση υπηρεσίας..." : "Search services..."}
                            className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#CBFF38] focus:bg-white"
                          />
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {clinicServices
                          .filter((s) => {
                            const q = serviceSearch.trim().toLowerCase();
                            if (!q) return true;
                            const n = String(s.treatment?.name || s.name || "").toLowerCase();
                            const c = String(s.treatment?.category || s.category || "").toLowerCase();
                            return n.includes(q) || c.includes(q);
                          })
                          .map(service => {
                            const isInline = inlineEditServiceId === service.id;
                            return (
                              <div
                                key={service.id}
                                className="group bg-white border border-gray-100 rounded-2xl p-4 hover:shadow-xl hover:border-[#CBFF38]/30 transition-all duration-300 flex flex-col justify-between"
                              >
                                <div>
                                  <div className="flex justify-between items-start mb-2">
                                    <div className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${service.isActive ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"
                                      }`}>
                                      {service.isActive ? "Active" : Number(service.price) <= 0 ? "Needs Price" : "Hidden"}
                                    </div>
                                    <div className="text-xs text-gray-400 font-medium">#{service.id.slice(0, 8)}</div>
                                  </div>
                                  <h5 className="font-bold text-gray-900 group-hover:text-black transition-colors line-clamp-1">
                                    {service.treatment?.name || service.name || "Unnamed Service"}
                                  </h5>
                                  <p className="text-xs text-gray-500 mt-1 line-clamp-2 min-h-[32px]">
                                    {service.treatment?.shortDescription || service.description || "No description available."}
                                  </p>
                                  <div className="mt-4 grid grid-cols-2 gap-2">
                                    <div className="bg-gray-50 rounded-lg p-2 flex flex-col items-center justify-center">
                                      <span className="text-[10px] text-gray-400 uppercase font-bold">Price</span>
                                      {isInline ? (
                                        <div className="flex items-center gap-1 mt-1">
                                          <input
                                            type="number"
                                            step="0.01"
                                            min="0.01"
                                            autoFocus
                                            value={inlinePriceDraft}
                                            onChange={(e) => setInlinePriceDraft(e.target.value)}
                                            onKeyDown={(e) => {
                                              if (e.key === "Enter") {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                handleQuickPriceSave(service);
                                              } else if (e.key === "Escape") {
                                                setInlineEditServiceId(null);
                                              }
                                            }}
                                            disabled={inlineSavingId === service.id}
                                            className="w-16 px-1.5 py-0.5 border-2 border-black rounded text-xs font-bold text-center bg-white outline-none"
                                          />
                                          <button
                                            type="button"
                                            disabled={inlineSavingId === service.id}
                                            onClick={() => handleQuickPriceSave(service)}
                                            className="p-1 bg-[#CBFF38] text-black rounded hover:bg-lime-300"
                                            title="Save price"
                                          >
                                            <Check className="w-3 h-3" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setInlineEditServiceId(null)}
                                            className="p-1 bg-gray-200 text-gray-600 rounded hover:bg-gray-300"
                                            title="Cancel"
                                          >
                                            <X className="w-3 h-3" />
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setInlineEditServiceId(service.id);
                                            setInlinePriceDraft(Number(service.price) > 0 ? String(Number(service.price)) : "");
                                          }}
                                          className="font-bold text-gray-900 hover:text-indigo-600 underline decoration-dotted underline-offset-2 cursor-pointer"
                                          title={isGreek ? "Πατήστε για γρήγορη αλλαγή τιμής" : "Click for quick price edit"}
                                        >
                                          €{Number(service.price || 0).toFixed(2).replace(/\.00$/, "")}
                                        </button>
                                      )}
                                    </div>
                                    <div className="bg-gray-50 rounded-lg p-2 flex flex-col items-center justify-center">
                                      <span className="text-[10px] text-gray-400 uppercase font-bold">Time</span>
                                      <span className="font-bold text-gray-900">{service.durationMinutes}m</span>
                                    </div>
                                  </div>
                                </div>
                                <div className="mt-4 pt-4 border-t border-gray-50 flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleEditService(service)}
                                    className="flex-1 text-xs font-bold py-2 bg-gray-50 text-gray-600 rounded-lg hover:bg-[#CBFF38]/20 hover:text-gray-900 transition-all"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    className={`p-2 rounded-lg transition-all ${service.isActive ? "text-gray-400 hover:text-red-500 hover:bg-red-50" : "text-green-500 hover:bg-green-50"
                                      }`}
                                    title={service.isActive ? "Deactivate" : "Activate"}
                                    onClick={async () => {
                                      try {
                                        await adminAPI.toggleServiceStatus(service.id, editingClinic!.id);
                                        toast.success(service.isActive ? "Service hidden" : "Service activated");
                                        fetchClinicServices(editingClinic!.id);
                                      } catch (err: any) {
                                        console.error("Toggle failed", err);
                                        toast.error(err?.response?.data?.message || "Failed to toggle service status.");
                                      }
                                    }}
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        {clinicServices.length === 0 && (
                          <div className="col-span-full py-12 bg-gray-50 rounded-3xl border-2 border-dashed border-gray-200 flex flex-col items-center text-center">
                            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                              <Plus className="w-8 h-8 text-gray-300" />
                            </div>
                            <h5 className="font-bold text-gray-900">No services yet</h5>
                            <p className="text-sm text-gray-500 max-w-xs mt-1">
                              This clinic doesn't have any services listed. Click "Add Service" to get started.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'staff' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap justify-between items-center gap-3">
                    <h4 className="font-bold text-gray-900 border-l-4 border-[#CBFF38] pl-3">Assigned Staff</h4>
                    <div className="relative">
                      <select
                        className="p-2 text-sm border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-[#CBFF38] bg-white transition-all shadow-sm"
                        onChange={async (e) => {
                          const userId = e.target.value;
                          if (!userId || !editingClinic) return;
                          try {
                            const user = users.find(u => u.id === userId);
                            const currentIds = user?.assignedClinics?.map((c: any) => c.id) || [];
                            await adminAPI.updateUser(userId, { assignedClinicIds: [...currentIds, editingClinic.id] });
                            dispatch(fetchUsers());
                          } catch (err) {
                            console.error("Failed to assign staff", err);
                            toast.error("Failed to assign staff member");
                          }
                          e.target.value = "";
                        }}
                      >
                        <option value="">-- Add Staff Member --</option>
                        {users
                          .filter(u =>
                            (u.role === 'doctor' || u.role === 'secretariat' || u.role === 'salesperson') &&
                            !(u.assignedClinics?.some((c: any) => c.id === editingClinic?.id))
                          )
                          .map(u => (
                            <option key={u.id} value={u.id}>{u.firstName} {u.lastName} ({u.role})</option>
                          ))
                        }
                      </select>
                    </div>
                  </div>
                  <div className="grid gap-3">
                    {users.filter(u => u.assignedClinics?.some((c: any) => c.id === editingClinic?.id) || u.id === editingClinic?.ownerId).map(u => (
                      <div key={u.id} className="p-4 bg-gray-50 rounded-2xl flex justify-between items-center border border-gray-100 hover:border-[#CBFF38]/30 transition-all shadow-sm">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center text-gray-400 font-bold border border-gray-200 shadow-inner">
                            {u.firstName?.[0] || "?"}{u.lastName?.[0] || ""}
                          </div>
                          <div>
                            <div className="text-sm font-bold text-gray-900">{u.firstName} {u.lastName}</div>
                            <div className="text-[10px] text-gray-500 uppercase font-bold tracking-wider">{u.role}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {u.id === editingClinic?.ownerId && (
                            <div className="flex flex-col items-end">
                              <span className="text-[9px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-bold uppercase border border-amber-200">Owner</span>
                            </div>
                          )}
                          {u.id !== editingClinic?.ownerId && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!(await confirmDialog({ message: `Remove ${u.firstName} from ${editingClinic?.name}?`, danger: true }))) return;
                                try {
                                  const currentIds = u.assignedClinics?.map((c: any) => c.id) || [];
                                  const newIds = currentIds.filter((id: string) => id !== editingClinic?.id);
                                  await adminAPI.updateUser(u.id, { assignedClinicIds: newIds });
                                  dispatch(fetchUsers());
                                } catch (err) {
                                  console.error("Failed to remove staff", err);
                                  toast.error("Failed to remove staff member");
                                }
                              }}
                              className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                              title="Unassign from Clinic"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'blocked' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h4 className="font-bold text-gray-900">Blocked Slots</h4>
                    <button
                      type="button"
                      onClick={() => {
                        if (isBlocking) setEditingBlockedSlot(null);
                        setIsBlocking(!isBlocking);
                      }}
                      className="text-sm bg-gray-900 text-white px-3 py-1.5 rounded-lg flex items-center gap-2"
                    >
                      {isBlocking ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                      {isBlocking ? "Cancel" : "Block New Slot"}
                    </button>
                  </div>

                  {isBlocking && (
                    <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs font-bold text-gray-500 uppercase">Start Time</label>
                          <input
                            type="datetime-local"
                            className="w-full p-2 bg-white border rounded-lg text-sm"
                            value={blockForm.startTime}
                            onChange={e => setBlockForm({ ...blockForm, startTime: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-gray-500 uppercase">End Time</label>
                          <input
                            type="datetime-local"
                            className="w-full p-2 bg-white border rounded-lg text-sm"
                            value={blockForm.endTime}
                            onChange={e => setBlockForm({ ...blockForm, endTime: e.target.value })}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-gray-500 uppercase">Reason</label>
                        <input
                          type="text"
                          placeholder="Short break, Maintenance, etc."
                          className="w-full p-2 bg-white border rounded-lg text-sm"
                          value={blockForm.reason}
                          onChange={e => setBlockForm({ ...blockForm, reason: e.target.value })}
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleBlockSlot}
                          className="bg-[#CBFF38] text-[#0B1120] font-bold px-4 py-2 rounded-lg text-sm shadow-sm"
                        >
                          {editingBlockedSlot ? "Update Block" : "Confirm Block"}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid gap-2">
                    {blockedSlots.map(s => (
                      <div key={s.id} className="p-3 bg-red-50 rounded-xl flex justify-between items-center text-red-700 border border-red-100">
                        <div>
                          <div className="font-bold text-sm">{s.reason || "Blocked Slot"}</div>
                          <div className="text-xs">
                            {new Date(s.startTime).toLocaleString()} - {new Date(s.endTime).toLocaleString()}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleEditBlockedSlot(s)}
                            className="p-1.5 hover:bg-gray-200 rounded-lg text-gray-500 transition-colors"
                            title="Edit Block"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUnblockSlot(s.id)}
                            className="p-1.5 hover:bg-red-100 rounded-lg text-red-500 transition-colors"
                            title="Remove Block"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {blockedSlots.length === 0 && !isBlocking && (
                      <div className="text-center py-10 bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200">
                        <XCircle className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                        <p className="text-gray-500">No blocked slots found for this clinic.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'bank' && (
                <div className="space-y-4">
                  <h4 className="font-bold text-gray-900 border-l-4 border-[#CBFF38] pl-3">Bank Details (Viva Wallet)</h4>
                  <p className="text-sm text-gray-500 mb-4">Provide clinic's IBAN details to enable direct payouts via Viva Wallet.</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-gray-700">Account Holder Name</label>
                      <input
                        type="text"
                        className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                        value={formData.bankAccountHolder || ""}
                        onChange={e => setFormData({ ...formData, bankAccountHolder: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-gray-700">IBAN</label>
                      <input
                        type="text"
                        className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none uppercase"
                        value={formData.bankIban || ""}
                        onChange={e => setFormData({ ...formData, bankIban: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-gray-700">Bank Name</label>
                      <input
                        type="text"
                        className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none"
                        value={formData.bankName || ""}
                        onChange={e => setFormData({ ...formData, bankName: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-gray-700">BIC / SWIFT (Optional)</label>
                      <input
                        type="text"
                        className="w-full p-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#CBFF38] outline-none uppercase"
                        value={formData.bankBic || ""}
                        onChange={e => setFormData({ ...formData, bankBic: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-6 border-t flex items-center justify-between gap-3 sticky bottom-0 bg-white">
                {['services', 'staff', 'blocked'].includes(activeTab) ? (
                  <>
                    <p className="text-xs text-gray-500 font-medium">
                      {isGreek ? "Οι αλλαγές σε αυτή την καρτέλα αποθηκεύονται απευθείας." : "Changes in this tab are saved directly."}
                    </p>
                    <button
                      type="button"
                      onClick={handleCloseModal}
                      className="px-6 py-2.5 bg-[#0B1120] text-white hover:bg-black rounded-xl font-bold transition-all"
                    >
                      {isGreek ? "Κλείσιμο" : "Done"}
                    </button>
                  </>
                ) : (
                  <div className="flex justify-end gap-3 w-full">
                    <button
                      type="button"
                      onClick={handleCloseModal}
                      className="px-6 py-2.5 text-gray-600 hover:bg-gray-100 rounded-xl font-bold transition-all"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex items-center gap-2 px-8 py-2.5 bg-[#0B1120] text-white rounded-xl hover:bg-black font-bold transition-all shadow-lg disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <Save className="w-5 h-5" /> {saving ? "Saving…" : editingClinic ? "Update Clinic" : "Create Clinic"}
                    </button>
                  </div>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
