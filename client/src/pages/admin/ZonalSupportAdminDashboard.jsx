import DashboardKit from '../../components/common/DashboardKit';
import CustomerSupportTicketReport from '../../components/admin/CustomerSupportTicketReport';
import PropertyProtectionEntry from '../../components/common/PropertyProtectionEntry';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';

import { Link, useLocation } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAuth } from '../../hooks/useAuth';
import { useSocket } from '../../hooks/useSocket';
import api from '../../services/api';
import SupportTicketWorkspace from '../../components/admin/SupportTicketWorkspace';
import TicketConversationModal from '../../components/common/TicketConversationModal';
import LawyerDirectoryPanel from '../../components/admin/LawyerDirectoryPanel';

// Lazy: the desk pulls in the Twilio SDK — keep it out of the dashboard chunk.
const SupportVoiceDesk = lazy(() => import('../../components/admin/SupportVoiceDesk'));

const ZonalSupportAdminDashboard = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ tickets: [] });
  const [selectedTicket, setSelectedTicket] = useState(null);
  const activeTab = useMemo(() => {
    const tab = new URLSearchParams(location.search).get('tab') || 'overview';
    return ['overview', 'tickets', 'escalations', 'voice', 'lawyers'].includes(tab) ? tab : 'overview';
  }, [location.search]);


  // Socket listener for real-time ticket list updates
  useEffect(() => {
    if (!socket) return;
    const refreshTickets = async () => {
      try {
        const ticketsRes = await api.get('/support/tickets');
        setData({ tickets: ticketsRes.data?.data || [] });
      } catch {}
    };
    socket.on('ticket:new_reply', refreshTickets);
    socket.on('ticket:created', refreshTickets);
    socket.on('ticket:updated', refreshTickets);
    return () => {
      socket.off('ticket:new_reply', refreshTickets);
      socket.off('ticket:created', refreshTickets);
      socket.off('ticket:updated', refreshTickets);
    };
  }, [socket]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const ticketsRes = await api.get('/support/tickets');
      setData({ tickets: ticketsRes.data?.data || [] });
    } catch {
      toast.error('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadDashboard(); }, [loadDashboard]);

  const openTicket = (ticket) => {
    setSelectedTicket(ticket);
  };

  const closeTicketModal = () => {
    setSelectedTicket(null);
  };

  const handleQuickAction = async (action, ticket) => {
    try {
      if (action === 'resolve') {
        await api.patch(`/support/tickets/${ticket.id}/resolve`);
        toast.success('Ticket resolved');
      } else if (action === 'assign_me') {
        await api.patch(`/support/tickets/${ticket.id}/assign`, { assigned_to: user.id });
        toast.success('Ticket assigned to you');
      } else if (action === 'escalate') {
        await api.post('/support/tickets/escalate', { ticketId: ticket.id });
        toast.success('Ticket escalated');
      }
      loadDashboard();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed');
    }
  };

  const handleTicketUpdated = () => {
    loadDashboard();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-admin-50 via-white to-admin-100/40 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
<DashboardKit
          activeValue={activeTab}
          title="Zonal Support"
          scope={user?.assigned_zone || 'Your zone'}
          actions={[{ label: 'Overview', detail: 'Your zone at a glance', to: '/admin/zonal-support-dashboard?tab=overview' }, { label: 'Tickets', detail: data.tickets?.length ? `${data.tickets.length} in inbox` : 'Support inbox', badge: data.tickets?.length || undefined, to: '/admin/zonal-support-dashboard?tab=tickets' }, { label: 'Escalations', detail: 'Senior action needed', to: '/admin/zonal-support-dashboard?tab=escalations' }, { label: 'Voice Desk', detail: 'Calls and follow-ups', to: '/admin/zonal-support-dashboard?tab=voice' }]}
          alert={{ title: 'Escalations across your zone', body: 'Review escalated support cases across your zone.', to: '/admin/zonal-support-dashboard?tab=escalations' }}
          services={[{ label: 'Lawyers', description: 'Lawyers covering your zone', to: '/admin/zonal-support-dashboard?tab=lawyers' }, { label: 'Refresh', description: 'Reload tickets and queue data', onClick: loadDashboard }]}
          servicesViewAll={{ to: '/admin/zonal-support-dashboard?tab=tickets' }}
        />
      <PropertyProtectionEntry />

        {activeTab === 'overview' && (
        <>
        <CustomerSupportTicketReport />
        </>
        )}

        {activeTab === 'tickets' && (
        <div className="zonal-support-tickets-section">
          <SupportTicketWorkspace tickets={data.tickets} loading={loading} user={user} onOpenTicket={openTicket} onTicketAction={handleQuickAction} mode="tickets" />
        </div>
        )}

        {activeTab === 'escalations' && (
          <SupportTicketWorkspace tickets={data.tickets} loading={loading} user={user} onOpenTicket={openTicket} onTicketAction={handleQuickAction} mode="escalations" />
        )}

        {/* Voice Desk Section — the zonal agent goes available here to answer in-app and PSTN calls */}
        {activeTab === 'voice' && (
        <section className="zonal-support-voice-section">
          <Suspense fallback={<p className="px-4 py-8 text-sm text-gray-500">Loading voice desk…</p>}>
            <SupportVoiceDesk tickets={data.tickets} onOpenTickets={openTicket} />
          </Suspense>
        </section>
        )}

        {/* Internal Lawyer Directory */}
        {activeTab === 'lawyers' && (
        <section className="zonal-support-lawyers-section">
          <LawyerDirectoryPanel />
        </section>
        )}
      </div>

      {selectedTicket && (
        <TicketConversationModal
          ticket={selectedTicket}
          user={user}
          socket={socket}
          onClose={closeTicketModal}
          onTicketUpdated={handleTicketUpdated}
          onAssign={(t) => handleQuickAction('assign_me', t)}
          onEscalate={(t) => handleQuickAction('escalate', t)}
          onResolve={(t) => handleQuickAction('resolve', t)}
          accentColor="amber"
        />
      )}
    </div>
  );
};

export default ZonalSupportAdminDashboard;
