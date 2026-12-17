import DashboardKit from '../../components/common/DashboardKit';
import { byDateDesc, countWhere, fmtCount, recentActivity, shortcutCards, statusChart } from '../../components/common/dashboardOverview';
import CustomerSupportTicketReport from '../../components/admin/CustomerSupportTicketReport';
import PropertyProtectionEntry from '../../components/common/PropertyProtectionEntry';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';

import { Link, useLocation } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAuth } from '../../hooks/useAuth';
import { useSocket } from '../../hooks/useSocket';
import api from '../../services/api';
import PropertyRequestWorkflowPanel from '../../components/admin/PropertyRequestWorkflowPanel';
import TenancyWorkflowPanel from '../../components/admin/TenancyWorkflowPanel';
import SupportTicketWorkspace from '../../components/admin/SupportTicketWorkspace';
import TicketConversationModal from '../../components/common/TicketConversationModal';
import LawyerDirectoryPanel from '../../components/admin/LawyerDirectoryPanel';

// Lazy: the desk pulls in the Twilio SDK — keep it out of the dashboard chunk.
const SupportVoiceDesk = lazy(() => import('../../components/admin/SupportVoiceDesk'));

const LgaSupportAdminDashboard = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ tickets: [] });
  const [selectedTicket, setSelectedTicket] = useState(null);
  const activeTab = useMemo(() => {
    const tab = new URLSearchParams(location.search).get('tab') || 'overview';
    return ['overview', 'property_requests', 'tenancy', 'tickets', 'escalations', 'voice', 'lawyers'].includes(tab) ? tab : 'overview';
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

  const handleTicketUpdated = (updatedTicket) => {
    if (!updatedTicket) return;
    loadDashboard();
  };

  const tickets = data.tickets || [];
  const ticketCards = [
    { label: 'Tickets', value: fmtCount(tickets.length), detail: 'in your inbox', to: '/admin/lga-support-dashboard?tab=tickets' },
    { label: 'Open Tickets', value: fmtCount(countWhere(tickets, (t) => t.status === 'open')), detail: 'waiting for action', to: '/admin/lga-support-dashboard?tab=tickets' },
    { label: 'In Progress', value: fmtCount(countWhere(tickets, (t) => t.status === 'in_progress')), detail: 'being handled', to: '/admin/lga-support-dashboard?tab=tickets' },
    { label: 'Resolved', value: fmtCount(countWhere(tickets, (t) => t.status === 'resolved')), detail: 'completed tickets', to: '/admin/lga-support-dashboard?tab=tickets' },
    { label: 'Escalated', value: fmtCount(countWhere(tickets, (t) => t.escalation_status && t.escalation_status !== 'none')), detail: 'needing senior action', to: '/admin/lga-support-dashboard?tab=escalations' },
    { label: 'Unread Replies', value: fmtCount(tickets.reduce((sum, t) => sum + (Number(t.unread_user_replies) || 0), 0)), detail: 'from customers', to: '/admin/lga-support-dashboard?tab=tickets' },
  ];
  const ticketChart = statusChart('Tickets by status', tickets, (t) => t.status,
    [['Open', ['open']], ['In Progress', ['in_progress']], ['Resolved', ['resolved']], ['Closed', ['closed']]],
    'Real tickets in your inbox');
  const ticketActivity = recentActivity(
    byDateDesc(tickets, (t) => t.created_at).map((t) => ({
      type: 'support_ticket',
      title: t.subject || `Ticket #${t.id}`,
      detail: [t.user_name || t.user_email, String(t.status || '').replace(/_/g, ' ')].filter(Boolean).join(' · '),
      date: t.created_at,
    })),
    { label: 'View all', to: '/admin/lga-support-dashboard?tab=tickets' },
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-admin-50 via-white to-admin-100/40 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
<DashboardKit
          activeValue={activeTab}
          title="LGA Support"
          subtitle="Tickets, property requests and tenancy cases in your local government."
          heroStats={[
            { label: 'Tickets', value: fmtCount(tickets.length), detail: 'in your inbox' },
            { label: 'Open', value: ticketCards[1].value, detail: 'waiting for action' },
            { label: 'Escalated', value: ticketCards[4].value, detail: 'needing senior action' },
          ]}
          statCards={[...ticketCards, ...shortcutCards([
            { label: 'Property Requests', description: 'Tenant requests in your LGA', to: '/admin/lga-support-dashboard?tab=property_requests' },
            { label: 'Tenancy', description: 'Grace and refunds', to: '/admin/lga-support-dashboard?tab=tenancy' },
            { label: 'Voice Desk', description: 'Voice support calls and follow-ups', to: '/admin/lga-support-dashboard?tab=voice' },
            { label: 'Lawyers', description: 'Lawyers covering your LGA', to: '/admin/lga-support-dashboard?tab=lawyers' },
          ])]}
          chart={ticketChart}
          activity={ticketActivity}
          scope={user?.assigned_city || user?.assigned_state || 'Your LGA'}
          actions={[{ label: 'Overview', detail: 'Your LGA at a glance', to: '/admin/lga-support-dashboard?tab=overview' }, { label: 'Property Requests', detail: 'Tenant requests', to: '/admin/lga-support-dashboard?tab=property_requests' }, { label: 'Tenancy', detail: 'Grace and refunds', to: '/admin/lga-support-dashboard?tab=tenancy' }, { label: 'Tickets', detail: data.tickets?.length ? `${data.tickets.length} in inbox` : 'Support inbox', badge: data.tickets?.length || undefined, to: '/admin/lga-support-dashboard?tab=tickets' }]}
          alert={{ title: 'Support inbox for your LGA', body: data.tickets?.length ? `${data.tickets.length} ticket${data.tickets.length === 1 ? '' : 's'} in the inbox waiting for attention.` : 'Open the support inbox for your LGA.', to: '/admin/lga-support-dashboard?tab=tickets' }}
          services={[{ label: 'Refresh', description: 'Reload tickets and queue data', onClick: loadDashboard }]}
          servicesViewAll={{ to: '/admin/lga-support-dashboard?tab=tickets' }}
        />
      {activeTab === 'overview' && <PropertyProtectionEntry />}

        {activeTab === 'overview' && (
        <>
        <CustomerSupportTicketReport />
        </>
        )}

        {activeTab === 'property_requests' && (
        <div className="lga-support-property-requests-section">
          <PropertyRequestWorkflowPanel mode="support" title="Property Requests in Your LGA" />
        </div>
        )}
        {activeTab === 'tenancy' && (
        <div className="lga-support-tenancy-section">
          <TenancyWorkflowPanel title="LGA Support Tenancy Grace and Refund Enablement" />
        </div>
        )}

        {activeTab === 'tickets' && (
        <div className="lga-support-tickets-section">
        <SupportTicketWorkspace tickets={data.tickets} loading={loading} user={user} onOpenTicket={openTicket} onTicketAction={handleQuickAction} mode="tickets" />
        </div>
        )}

        {activeTab === 'escalations' && (
        <SupportTicketWorkspace tickets={data.tickets} loading={loading} user={user} onOpenTicket={openTicket} onTicketAction={handleQuickAction} mode="escalations" />
        )}

        {/* Voice Desk Section (Phase 3) — scoped to this LGA's line */}
        {activeTab === 'voice' && (
        <section className="lga-support-voice-section">
          <Suspense fallback={<p className="px-4 py-8 text-sm text-gray-500">Loading voice desk…</p>}>
            <SupportVoiceDesk tickets={data.tickets} onOpenTickets={openTicket} />
          </Suspense>
        </section>
        )}

        {/* Internal Lawyer Directory */}
        {activeTab === 'lawyers' && (
        <section className="lga-support-lawyers-section">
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

export default LgaSupportAdminDashboard;
