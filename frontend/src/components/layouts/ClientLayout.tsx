import React, { Suspense, useEffect, useState } from 'react';
import { PageLoader } from '@/components/atoms/PageLoader';
import { NavLink } from 'react-router-dom';
import { useSelector } from 'react-redux';
import type { RootState } from '@/store';
import { css } from '@emotion/css';
import {
  TbCalendarClock,
  TbSettings,
  TbReceipt2,
  TbHome,
  TbMessage,
  TbBell
} from "react-icons/tb";
import { ImProfile } from "react-icons/im";
import { HiOutlineGift } from "react-icons/hi2";
import { FaStar, FaBookOpen } from "react-icons/fa";
import { IoPersonAddOutline } from "react-icons/io5";

const navContainer = css`
  background: white;
  border-bottom: 1px solid #f1f5f9;
  position: sticky;
  top: 52px;
  @media (min-width: 640px) {
    top: 64px;
  }
  @media (min-width: 768px) {
    top: 76px;
  }
  z-index: 990;
  width: 100%;
  max-width: 100vw;
  box-sizing: border-box;
  overflow: hidden;
`;

const navScroller = css`
  width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
  scroll-behavior: smooth;
  &::-webkit-scrollbar {
    display: none;
  }
`;

const navContent = css`
  display: inline-flex;
  padding: 0 1rem;
  gap: 1rem;
  @media (min-width: 640px) {
    gap: 1.25rem;
  }
  height: 3.25rem;
  align-items: center;
  white-space: nowrap;
  min-width: max-content;
`;

const navItem = css`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  text-decoration: none;
  color: #64748b;
  font-size: 0.65rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  white-space: nowrap;
  padding: 0.5rem 0;
  border-bottom: 2px solid transparent;
  transition: all 0.2s ease;

  &:hover {
    color: #1e293b;
  }

  &.active {
    color: #000;
    border-bottom-color: #cbff38;
  }
`;

const ClientLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useSelector((state: RootState) => state.auth);
  const [isGreek, setIsGreek] = useState<boolean>(
    () => typeof window === 'undefined' || localStorage.getItem('preferredLang') !== 'en'
  );

  useEffect(() => {
    const handleLang = () => setIsGreek(localStorage.getItem('preferredLang') !== 'en');
    window.addEventListener('storage', handleLang);
    window.addEventListener('languagechange', handleLang);
    return () => {
      window.removeEventListener('storage', handleLang);
      window.removeEventListener('languagechange', handleLang);
    };
  }, []);

  if (!isAuthenticated || user?.role !== 'client') {
    return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
  }

  const menuItems = [
    { title: isGreek ? "ΑΡΧΙΚΗ" : "Home", icon: <TbHome size={15} />, link: "/" },
    { title: isGreek ? "ΤΑ ΡΑΝΤΕΒΟΥ ΜΟΥ" : "My Appointments", icon: <TbCalendarClock size={15} />, link: "/appointments" },
    { title: isGreek ? "ΠΡΟΣΩΠΙΚΑ ΣΤΟΙΧΕΙΑ" : "Personal Details", icon: <ImProfile size={15} />, link: "/personal-details" },
    { title: isGreek ? "ΠΛΗΡΩΜΕΣ" : "Payments", icon: <TbReceipt2 size={15} />, link: "/payments" },
    { title: isGreek ? "ΔΩΡΟΚΑΡΤΕΣ" : "Gift Cards", icon: <HiOutlineGift size={15} />, link: "/gift-card" },
    { title: isGreek ? "ΟΙ ΚΡΙΤΙΚΕΣ ΜΟΥ" : "My Reviews", icon: <FaStar size={14} />, link: "/reviews" },
    { title: isGreek ? "ΕΙΔΟΠΟΙΗΣΕΙΣ" : "Notifications", icon: <TbBell size={15} />, link: "/notifications" },
    { title: isGreek ? "ΤΑ ΜΗΝΥΜΑΤΑ ΣΑΣ" : "Your inbox", icon: <TbMessage size={15} />, link: "/messages" },
    { title: "Blog", icon: <FaBookOpen size={14} />, link: "/blog" },
    { title: isGreek ? "ΡΥΘΜΙΣΕΙΣ" : "Settings", icon: <TbSettings size={15} />, link: "/settings" },
    { title: isGreek ? "Ο ΛΟΓΑΡΙΑΣΜΟΣ ΜΟΥ" : "My Account", icon: <TbHome size={15} />, link: "/my-account" },
  ];

  return (
    <div className="min-h-screen bg-[#f8fafc] w-full max-w-full overflow-x-clip">
      <div className={navContainer}>
        <div className={navScroller}>
          <div className={navContent}>
            {menuItems.map((item) => (
              <NavLink
                key={item.link}
                to={item.link}
                className={({ isActive }) => `${navItem} ${isActive ? 'active' : ''}`}
                end={item.link === "/"}
              >
                <span className="text-[#CBFF38]">{item.icon}</span>
                <span>{item.title}</span>
              </NavLink>
            ))}
          </div>
        </div>
      </div>
      <main className="w-full min-w-0">
        <Suspense fallback={<PageLoader />}>{children}</Suspense>
      </main>
    </div>
  );
};

export default ClientLayout;
