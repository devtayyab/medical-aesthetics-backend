import React, { Suspense, useState } from"react";
import { PageLoader } from "@/components/atoms/PageLoader";
import { useLocation } from "react-router-dom";
import { Sidebar } from"@/components/organisms/Sidebar";
import { Menu, X } from"lucide-react";

type Props = { children: React.ReactNode };

const AdminLayout: React.FC<Props> = ({ children }) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('admin_sidebar_collapsed') === 'true';
  });

  const toggleCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('admin_sidebar_collapsed', String(next));
      return next;
    });
  };

  const location = useLocation();
  const isCalendar = location.pathname.includes('/calendar');

  return (
  <div className="flex h-[calc(100vh-56px)] sm:h-[calc(100vh-64px)] bg-[#F8FAFC] relative">
  {/* Mobile Toggle Button */}
  <button 
  onClick={() => setIsSidebarOpen(!isSidebarOpen)}
  className="lg:hidden fixed bottom-6 right-6 z-[1001] size-14 bg-black text-[#CBFF38] rounded-full shadow-2xl flex items-center justify-center transition-transform active:scale-95 shadow-lime-500/20"
  >
  {isSidebarOpen ? <X size={24} /> : <Menu size={24} />}
  </button>

  {/* Backdrop for mobile */}
  {isSidebarOpen && (
  <div 
  className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[1000] lg:hidden transition-opacity"
  onClick={() => setIsSidebarOpen(false)}
  />
  )}

  {/* Sidebar Container */}
  <div className={`
  fixed lg:relative top-[56px] sm:top-[64px] lg:top-0 bottom-0 left-0 z-[1001] lg:z-10 transform lg:translate-x-0 transition-all duration-300 ease-in-out h-[calc(100vh-56px)] sm:h-[calc(100vh-64px)] lg:h-full
  ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
  `}>
  <Sidebar 
    onNavigate={() => setIsSidebarOpen(false)}
    isCollapsed={isCollapsed}
    onToggleCollapse={toggleCollapse}
  />
  </div>

 {/* Main Content Area */}
 <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
 <main className={`flex-1 flex flex-col min-h-0 min-w-0 h-full ${isCalendar ? "overflow-y-hidden overflow-x-auto p-0" : "overflow-y-auto overflow-x-auto p-3 sm:p-4 md:p-8"}`} style={{ WebkitOverflowScrolling: 'touch' }}>
 <div className={isCalendar ? "w-full h-full flex flex-col min-h-0 min-w-0" : "w-full max-w-[1600px] mx-auto h-full min-w-0"}>
 {/* Only the page area waits for its code; the sidebar stays on screen. */}
 <Suspense fallback={<PageLoader />}>{children}</Suspense>
 </div>
 </main>
 </div>
 </div>
 );
};

export default AdminLayout;
