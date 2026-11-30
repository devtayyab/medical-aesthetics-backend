import React, { useEffect } from"react";
import { useDispatch, useSelector } from"react-redux";
import { fetchClinicProfile } from"@/store/slices/clinicSlice";
import { RootState } from"@/store";
import { AppDispatch } from"@/store";
import { useLanguage } from "@/hooks/useLanguage";

export const Profile: React.FC = () => {
 const dispatch = useDispatch<AppDispatch>();
 const { isGreek } = useLanguage();
 const { profile, myClinics, isLoading, error } = useSelector(
 (state: RootState) => state.clinic
 );
 const activeClinicId = profile?.id || localStorage.getItem('activeClinicId') || myClinics?.[0]?.id || undefined;

 useEffect(() => {
 if (!profile) {
   dispatch(fetchClinicProfile(activeClinicId));
 }
 }, [dispatch, profile, activeClinicId]);

 if (isLoading) return <div>{isGreek ? "Φόρτωση..." : "Loading..."}</div>;
 if (error) return <div className="text-red-500">{error}</div>;
 if (!profile) return <div>{isGreek ? "Το προφίλ δεν βρέθηκε." : "Profile not found."}</div>;

 return (
 <div className="p-4 max-w-2xl mx-auto">
 <h2 className="text-2xl font-bold mb-4">{isGreek ? "Προφίλ κλινικής" : "Clinic Profile"}</h2>
 <p>
 <strong>{isGreek ? "Επωνυμία:" : "Name:"}</strong> {profile.name}
 </p>
 <p>
 <strong>{isGreek ? "Περιγραφή:" : "Description:"}</strong> {profile.description}
 </p>
 <p>
 <strong>{isGreek ? "Διεύθυνση:" : "Address:"}</strong> {profile.address?.street},{""}
 {profile.address?.city}, {profile.address?.state}{""}
 {profile.address?.zipCode}
 </p>
 <p>
 <strong>{isGreek ? "Τηλέφωνο:" : "Phone:"}</strong> {profile.phone}
 </p>
 <p>
 <strong>Email:</strong> {profile.email}
 </p>
 </div>
 );
};
