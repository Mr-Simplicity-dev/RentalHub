import './ConnectionJourney.css';
import DisputeHandoverPanel from '../components/common/DisputeHandoverPanel';
import SupportContactForms from '../components/common/SupportContactForms';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SocketContext } from '../context/SocketContext';
import { useAuth } from '../hooks/useAuth';
import { messageService } from '../services/messageService';
import { toast } from 'react-toastify';
import BackToDashboard from '../components/common/BackToDashboard';
import { useTranslation } from 'react-i18next';
import { FaPaperclip, FaFile, FaTimes } from 'react-icons/fa';
import TranslationResult from '../components/common/TranslationResult';
import { multilingualService } from '../services/multilingualService';
import { canTranslateMessageRecord, translationTargetLanguage } from '../utils/translationUi';

const roleLabel = (role, t) => {
  if (role === 'super_admin') return t('messages.roles.super_admin');
  if (role === 'admin' || role === 'lga_admin') return t('messages.roles.lga_admin');
  if (role === 'landlord') return t('messages.roles.landlord');
  if (role === 'tenant') return t('messages.roles.tenant');
  return role || t('messages.roles.user');
};

const formatDateTime = (value) => {
  if (!value) return '';
  return new Date(value).toLocaleString();
};

const ESCALATION_TICKET_OPTIONS = [
  { value: 'approval_pending', labelKey: 'messages.ticket_status.approval_pending' },
  { value: 'under_review', labelKey: 'messages.ticket_status.under_review' },
  { value: 'approved', labelKey: 'messages.ticket_status.approved' },
  { value: 'rejected', labelKey: 'messages.ticket_status.rejected' },
];

const Messages = () => {
  const { user } = useAuth();
  const { socket } = useContext(SocketContext) || {};
  const { t, i18n } = useTranslation();

  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [escalations, setEscalations] = useState([]);

  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [loadingEscalations, setLoadingEscalations] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingEscalationId, setUpdatingEscalationId] = useState('');
  const [translationEnabled, setTranslationEnabled] = useState(false);
  const [messageTranslations, setMessageTranslations] = useState({});
  const [translatingMessageId, setTranslatingMessageId] = useState(null);

  const [recipientRoleFilter, setRecipientRoleFilter] = useState('');
  const [recipientRoles, setRecipientRoles] = useState(null);
  const [recipientSearch, setRecipientSearch] = useState('');
  const recipientRequest = useRef(0);
  const [compose, setCompose] = useState({
    receiver_id: '',
    subject: '',
    message_text: '',
    message_type: 'general',
  });
  const [attachedFiles, setAttachedFiles] = useState([]);
  const fileInputRef = useRef(null);

  const userRole = String(user?.user_type || '').trim().toLowerCase();
  const isLgaAdmin = ['admin', 'lga_admin'].includes(userRole);
  const isTenantOrLandlord = ['tenant', 'landlord'].includes(userRole);
  const canCompose = recipientRoles !== null ? recipientRoles.length > 0 : isLgaAdmin || userRole === 'super_admin' || isTenantOrLandlord;
  const canUseEscalation = isLgaAdmin;
  const canViewEscalations = isLgaAdmin || userRole === 'super_admin';
  const otherRole = String(selectedConversation?.other_user_type || '').trim().toLowerCase();
  const canTranslateConversation =
    (userRole === 'landlord' && otherRole === 'tenant') ||
    (userRole === 'tenant' && otherRole === 'landlord');

  const roleOptions = useMemo(() => {
    if (!userRole || !canCompose) return [];
    const fallback = userRole === 'super_admin' ? ['lga_admin', 'tenant', 'landlord'] :
      isLgaAdmin ? ['tenant', 'landlord', 'super_admin'] : isTenantOrLandlord ? ['lga_admin', 'super_admin'] : [];
    const roles = recipientRoles ?? fallback.map(value => ({value,label:roleLabel(value,t)}));
    return [{value:'',label:t('messages.all_allowed_roles')}, ...roles.map(option=>({
      ...option, label: ['lga_admin','super_admin','tenant','landlord'].includes(option.value) ? roleLabel(option.value,t) : option.label,
    }))];
  }, [canCompose, isLgaAdmin, userRole, isTenantOrLandlord, recipientRoles, t]);

  /* ---------------- LOADERS ---------------- */

  const loadConversations = useCallback(async () => {
    setLoadingConversations(true);
    try {
      const res = await messageService.getConversations();
      setConversations(res?.data || []);
    } catch (error) {
      toast.error(error?.response?.data?.message || t('messages.load_conversations_failed'));
    } finally {
      setLoadingConversations(false);
    }
  }, [t]);

  const loadConversationMessages = useCallback(async (otherUserId) => {
    if (!otherUserId) return;

    setLoadingMessages(true);
    try {
      const res = await messageService.getConversationWithUser(otherUserId, { mark_read: false });
      setMessages(res?.data || []);
      if (document.visibilityState !== 'visible') return;
      await messageService.markConversationAsRead(otherUserId);

      setConversations((prev) =>
        prev.map((c) =>
          c.other_user_id === otherUserId ? { ...c, unread_count: 0 } : c
        )
      );
    } catch (error) {
      toast.error(error?.response?.data?.message || t('messages.load_conversation_failed'));
    } finally {
      setLoadingMessages(false);
    }
  }, [t]);

  const loadRecipients = useCallback(async (role = '', q = '') => {
    const request = ++recipientRequest.current;
    setLoadingRecipients(true);
    try {
      const res = await messageService.getRecipients({ role, q });
      if (request !== recipientRequest.current) return;
      setRecipients(res?.data || []);
      if (Array.isArray(res?.recipient_roles)) setRecipientRoles(res.recipient_roles);
    } catch (error) {
      toast.error(error?.response?.data?.message || t('messages.load_recipients_failed'));
      if (request === recipientRequest.current) setRecipients([]);
    } finally {
      if (request === recipientRequest.current) setLoadingRecipients(false);
    }
  }, [t]);

  const loadEscalations = useCallback(async () => {
    if (!canViewEscalations) return;

    setLoadingEscalations(true);
    try {
      const res = await messageService.getEscalations();
      setEscalations(res?.data || []);
    } catch (error) {
      toast.error(error?.response?.data?.message || t('messages.load_escalations_failed'));
    } finally {
      setLoadingEscalations(false);
    }
  }, [canViewEscalations, t]);

  /* ---------------- EFFECTS ---------------- */

  useEffect(() => {
    loadConversations();
    loadEscalations();
  }, [loadConversations, loadEscalations]);
  useEffect(() => {
    setRecipientRoles(null); setRecipients([]); setRecipientRoleFilter(''); setRecipientSearch('');
    setCompose({receiver_id:'',subject:'',message_text:'',message_type:'general'});
    recipientRequest.current++;
  }, [user?.id]);
  useEffect(() => {
    if (!user?.id) return undefined;
    const timer = setTimeout(() => loadRecipients(recipientRoleFilter, recipientSearch), 220);
    return () => { clearTimeout(timer); recipientRequest.current++; };
  }, [loadRecipients, recipientRoleFilter, recipientSearch, user?.id]);

  useEffect(() => {
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (document.visibilityState !== 'visible') return;
        void loadConversations();
        if (selectedConversation?.other_user_id) void loadConversationMessages(selectedConversation.other_user_id);
      }, 150);
    };
    const events = ['connect', 'message:new', 'message:deleted', 'unread:changed'];
    events.forEach(event => socket?.on(event, refresh));
    document.addEventListener('visibilitychange', refresh);
    return () => { clearTimeout(timer); events.forEach(event => socket?.off(event, refresh)); document.removeEventListener('visibilitychange', refresh); };
  }, [socket, selectedConversation?.other_user_id, loadConversations, loadConversationMessages]);

  useEffect(() => {
    let active = true;
    multilingualService.getConfig()
      .then((res) => {
        if (active) setTranslationEnabled(Boolean(res?.data?.features?.messageTranslationEnabled));
      })
      .catch(() => setTranslationEnabled(false));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setMessageTranslations({});
  }, [selectedConversation?.other_user_id]);

  useEffect(() => {
    if (!canUseEscalation || compose.message_type !== 'escalation') return;
    if (recipientRoleFilter !== 'super_admin') {
      setRecipientRoleFilter('super_admin');
    }
  }, [canUseEscalation, compose.message_type, recipientRoleFilter]);

  /* ---------------- ACTIONS ---------------- */

  const handleSelectConversation = async (conversation) => {
    setSelectedConversation(conversation);
    setCompose((prev) => ({
      ...prev,
      receiver_id: String(conversation.other_user_id),
      message_type: isLgaAdmin && conversation.other_user_type === 'super_admin' ? 'escalation' : 'general',
    }));
    await loadConversationMessages(conversation.other_user_id);
  };

  const handleTranslateMessage = async (message) => {
    if (!message?.id || translatingMessageId !== null) return;
    setTranslatingMessageId(message.id);
    try {
      const response = await messageService.translateMessage(
        message.id,
        translationTargetLanguage(i18n.language)
      );
      setMessageTranslations((prev) => ({ ...prev, [message.id]: response?.data || null }));
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Translation failed. Please try again.');
    } finally {
      setTranslatingMessageId(null);
    }
  };

  const handleSendMessage = async (event) => {
    event.preventDefault();

    if (!canCompose) {
      toast.error(t('messages.receive_only_error'));
      return;
    }

    const receiverId =
      Number(compose.receiver_id) || Number(selectedConversation?.other_user_id);

    if (!receiverId) return toast.error(t('messages.select_recipient_error'));
    if (!compose.message_text.trim()) return toast.error(t('messages.message_required'));
    if (compose.message_type === 'escalation' && !compose.subject.trim())
      return toast.error(t('messages.escalation_subject_required'));


    setSending(true);

    try {
      const payload = {
        receiver_id: receiverId,
        message_text: compose.message_text.trim(),
        ...(compose.subject.trim() ? {subject: compose.subject.trim()} : {}),
        message_type: compose.message_type,
      };

      const res = await messageService.sendMessage(payload);

      if (!res.success) throw new Error(res.message);

      toast.success(t('messages.sent_success'));

      setCompose((prev) => ({
        ...prev,
        message_text: '',
        subject: prev.message_type === 'escalation' ? '' : prev.subject,
      }));

      if (selectedConversation?.other_user_id === receiverId) {
        await loadConversationMessages(receiverId);
      } else {
        await loadConversations();
      }

      await loadEscalations();
    } catch (error) {
      toast.error(error?.response?.data?.message || error.message || t('messages.send_failed'));
    } finally {
      setSending(false);
    }
  };

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files || []);
    setAttachedFiles((prev) => [...prev, ...files].slice(0, 3));
    e.target.value = '';
  };

  const removeAttachedFile = (index) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleOpenEscalationThread = async (item) => {
    if (!item?.sender_id) {
      toast.error(t('messages.open_thread_failed'));
      return;
    }

    const matchingConversation = conversations.find(
      (c) => Number(c.other_user_id) === Number(item.sender_id)
    );

    if (matchingConversation) {
      await handleSelectConversation(matchingConversation);
      return;
    }

    const fallbackConversation = {
      other_user_id: Number(item.sender_id),
      other_user_name: item.sender_name || 'User',
      other_user_type: item.sender_role || 'admin',
    };
    await handleSelectConversation(fallbackConversation);
  };

  const handleMarkEscalationHandled = async (item) => {
    try {
      setUpdatingEscalationId(`handled-${item.id}`);
      await messageService.markEscalationHandled(item.id);
      setEscalations((prev) => prev.map((row) => (
        Number(row.id) === Number(item.id)
          ? { ...row, is_read: true, is_handled: true, handled_at: new Date().toISOString() }
          : row
      )));
      toast.success(t('messages.escalation_handled_success'));
    } catch (error) {
      toast.error(error?.response?.data?.message || t('messages.escalation_handled_failed'));
    } finally {
      setUpdatingEscalationId(null);
    }
  };

  const handleConvertEscalationToTicket = (item) => {
    if (item.ticket_status) {
      toast.info(t('messages.escalation_already_tracked'));
      return;
    }

    const persist = async () => {
      try {
        setUpdatingEscalationId(`ticket-${item.id}`);
        const res = await messageService.convertEscalationToTicket(item.id);
        const nextStatus = res?.data?.ticket_status || 'approval_pending';
        setEscalations((prev) => prev.map((row) => (
          Number(row.id) === Number(item.id)
            ? { ...row, ticket_status: nextStatus }
            : row
        )));
        toast.success(t('messages.escalation_converted_success'));
      } catch (error) {
        toast.error(error?.response?.data?.message || t('messages.escalation_convert_failed'));
      } finally {
        setUpdatingEscalationId('');
      }
    };

    persist();
  };

  const handleEscalationTicketStatusChange = (item, status) => {
    const persist = async () => {
      try {
        setUpdatingEscalationId(`ticket-${item.id}`);
        await messageService.updateEscalationTicketStatus(item.id, status);
        setEscalations((prev) => prev.map((row) => (
          Number(row.id) === Number(item.id)
            ? { ...row, ticket_status: status }
            : row
        )));
      } catch (error) {
        toast.error(error?.response?.data?.message || t('messages.ticket_update_failed'));
      } finally {
        setUpdatingEscalationId('');
      }
    };

    persist();
  };

  /* ---------------- UI ---------------- */

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="connection-hero mb-6">
        <h1 className="text-2xl font-bold">{t('messages.title')}</h1>
        <BackToDashboard className="connection-back" />
      </div>

      <DisputeHandoverPanel />
      <SupportContactForms peerId={selectedConversation?.other_user_id} />
      <div className="connection-inbox grid grid-cols-1 gap-4 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)] lg:gap-6">
        <div className="card min-w-0" data-tour-id="messages-conversations-workflow">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold">{t('messages.conversations')}</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadConversations}
            >
              {t('common.refresh')}
            </button>
          </div>

          {loadingConversations ? (
            <p className="text-sm text-gray-500">{t('messages.loading_conversations')}</p>
          ) : conversations.length === 0 ? (
            <p className="text-sm text-gray-500">{t('messages.no_conversations')}</p>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={Number(selectedConversation?.other_user_id) === Number(c.other_user_id)} onClick={() => handleSelectConversation(c)}
                  className={`w-full text-left rounded-lg border p-3 ${
                    Number(selectedConversation?.other_user_id) === Number(c.other_user_id)
                      ? 'border-primary-500 bg-primary-50'
                      : 'border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="min-w-0 break-words font-medium">{c.other_user_name}</span>
                    {Number(c.unread_count) > 0 && (
                      <span className="text-xs bg-red-600 text-white rounded-full px-2 py-0.5">
                        {c.unread_count}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-500">
                    {roleLabel(c.other_user_type, t)}
                  </div>
                  <div className="text-sm text-gray-700 truncate mt-1">{c.message_text}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          {canCompose ? (
            <div className="card" data-tour-id="messages-compose-workflow">
              <h2 className="font-semibold mb-4">{t('messages.compose')}</h2>
              <form onSubmit={handleSendMessage} className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('messages.recipient_role')}</label>
                    <select
                      className="input"
                      value={recipientRoleFilter}
                      onChange={(e) => {
                        setRecipientRoleFilter(e.target.value);
                        setRecipients([]); setRecipientSearch('');
                        setCompose((prev) => ({ ...prev, receiver_id: '', message_type: isLgaAdmin && e.target.value === 'super_admin' ? 'escalation' : 'general' }));
                      }}
                    >
                      {roleOptions.map((role) => (
                        <option key={role.value || 'all'} value={role.value}>
                          {role.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-1">{t('messages.recipient')}</label>
                    <input className="input mb-2" aria-label="Search recipients" placeholder="Search recipient name" value={recipientSearch} onChange={e=>{setRecipientSearch(e.target.value);setRecipients([]);setCompose(prev=>({...prev,receiver_id:''}));}} />
                    <select
                      className="input"
                      value={compose.receiver_id}
                      disabled={loadingRecipients}
                      onChange={(e) => {
                        const target = recipients.find(item => String(item.id) === e.target.value);
                        setCompose(prev=>({...prev,receiver_id:e.target.value,message_type:isLgaAdmin&&target?.user_type==='super_admin'?'escalation':'general'}));
                      }}
                    >
                      <option value="">
                        {loadingRecipients ? t('messages.loading_recipients') : t('messages.select_recipient')}
                      </option>
                      {recipients.map((recipient) => (
                        <option key={recipient.id} value={recipient.id}>
                          {recipient.full_name} ({recipient.role_label || roleLabel(recipient.user_type, t)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {canUseEscalation && (
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('messages.message_type')}</label>
                    <select
                      className="input"
                      value={compose.message_type}
                      onChange={(e) => setCompose((prev) => ({ ...prev, message_type: e.target.value }))}
                    >
                      <option value="general">{t('messages.general')}</option>
                      <option value="escalation">{t('messages.escalation_to_super')}</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium mb-1">{t('messages.subject_optional')}</label>
                  <input
                    type="text"
                    className="input"
                    value={compose.subject}
                    onChange={(e) => setCompose((prev) => ({ ...prev, subject: e.target.value }))}
                    placeholder={t('messages.subject')}
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">{t('messages.message')}</label>
                  <textarea
                    className="input h-28"
                    value={compose.message_text}
                    onChange={(e) => setCompose((prev) => ({ ...prev, message_text: e.target.value }))}
                    placeholder={t('messages.type_message')}
                  />
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => toast.info(t('messages.private_documents', 'Send documents through a private support ticket.'))}
                      className="p-2 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                      title={t('messages.attachment')}
                    >
                      <FaPaperclip size={16} />
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/*,.pdf,.doc,.docx,.txt"
                      className="hidden"
                      onChange={handleFileSelect}
                    />
                  </div>
                  {attachedFiles.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {attachedFiles.map((file, i) => (
                        <span key={i} className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 rounded text-xs text-gray-700">
                          <FaFile size={12} />
                          {file.name.length > 20 ? file.name.slice(0, 17) + '...' : file.name}
                          <button type="button" onClick={() => removeAttachedFile(i)} className="text-gray-400 hover:text-red-500 ml-1">
                            <FaTimes size={10} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button className="btn btn-primary" type="submit" disabled={sending}>
                    {sending ? t('messages.sending') : t('messages.send_message')}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="card">
              <h2 className="font-semibold mb-2">{t('messages.inbox')}</h2>
              <p className="text-sm text-gray-600">
                {t('messages.receive_only')}
              </p>
            </div>
          )}

          <div className="card">
            <h2 className="font-semibold mb-4">
              {selectedConversation
                ? t('messages.conversation_with', { name: selectedConversation.other_user_name })
                : t('messages.conversation')}
            </h2>

            {!selectedConversation ? (
              <p className="text-sm text-gray-500">
                {t('messages.select_conversation_hint')}
              </p>
            ) : loadingMessages ? (
              <p className="text-sm text-gray-500">{t('messages.loading_messages')}</p>
            ) : messages.length === 0 ? (
              <p className="text-sm text-gray-500">{t('messages.no_messages')}</p>
            ) : (
              <div className="space-y-3 max-h-[460px] overflow-y-auto">
                {messages.map((m) => {
                  const own = Number(m.sender_id) === Number(user?.id);
                  const canTranslateMessage = canTranslateMessageRecord(m);
                  return (
                    <div key={m.id} className={`flex ${own ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] rounded-lg p-3 ${own ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-900'}`}>
                        {m.subject && (
                          <div className={`text-xs font-semibold mb-1 ${own ? 'text-primary-100' : 'text-gray-600'}`}>
                            {m.subject}
                          </div>
                        )}
                        <p className="connection-message text-sm whitespace-pre-wrap">{m.message_text}</p>
                        {translationEnabled && canTranslateConversation && canTranslateMessage && (
                          <button
                            type="button"
                            className={`text-[11px] underline mt-1 ${own ? 'text-primary-100' : 'text-gray-600'}`}
                            onClick={() => handleTranslateMessage(m)}
                            disabled={translatingMessageId === m.id}
                          >
                            {translatingMessageId === m.id ? 'Translating…' : 'Translate'}
                          </button>
                        )}
                        {messageTranslations[m.id] && (
                          <TranslationResult
                            originalText={messageTranslations[m.id].original_text}
                            translatedText={messageTranslations[m.id].translated_text}
                            label={messageTranslations[m.id].machine_translation_label}
                          />
                        )}
                        <div className={`text-[11px] mt-1 ${own ? 'text-primary-100' : 'text-gray-500'}`}>
                          {formatDateTime(m.created_at)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {canViewEscalations && (
            <div className="card">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-semibold">{t('messages.escalation_feed')}</h2>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={loadEscalations}
                >
                  {t('common.refresh')}
                </button>
              </div>

              {loadingEscalations ? (
                <p className="text-sm text-gray-500">{t('messages.loading_escalations')}</p>
              ) : escalations.length === 0 ? (
                <p className="text-sm text-gray-500">{t('messages.no_escalations')}</p>
              ) : (
                <ul className="space-y-3 text-sm">
                  {escalations.map((item) => (
                    <li key={item.id} className="border border-gray-200 rounded-lg p-3">
                      <div className="font-semibold">{item.subject || t('messages.escalation')}</div>
                      <p className="text-gray-700 mt-1 whitespace-pre-wrap">{item.message_text}</p>
                      <div className="text-xs text-gray-500 mt-2">
                        {t('messages.escalation_meta', {
                          sender: item.sender_name,
                          senderRole: roleLabel(item.sender_role, t),
                          receiver: item.receiver_name,
                          receiverRole: roleLabel(item.receiver_role, t),
                          date: formatDateTime(item.created_at),
                        })}
                      </div>
                      {(item.ticket_updated_at || item.handled_at) && (
                        <div className="text-[11px] text-gray-500 mt-1">
                          {item.ticket_updated_at && (
                            <>
                              {t('messages.ticket_updated_by', {
                                name: item.ticket_updated_by_name || t('common.unknown'),
                                date: formatDateTime(item.ticket_updated_at),
                              })}
                            </>
                          )}
                          {item.ticket_updated_at && item.handled_at ? ' · ' : ''}
                          {item.handled_at && (
                            <>
                              {t('messages.handled_by', {
                                name: item.handled_by_name || t('common.unknown'),
                                date: formatDateTime(item.handled_at),
                              })}
                            </>
                          )}
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenEscalationThread(item)}
                          className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
                        >
                          {t('messages.open_full_thread')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMarkEscalationHandled(item)}
                          disabled={Boolean(item.is_handled || item.handled_at || item.is_read) || updatingEscalationId === `handled-${item.id}`}
                          className="rounded-md border border-green-300 bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700 hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {item.is_handled || item.handled_at || item.is_read ? t('messages.handled') : updatingEscalationId === `handled-${item.id}` ? t('common.saving') : t('messages.mark_handled')}
                        </button>
                        {!item.ticket_status ? (
                          <button
                            type="button"
                            onClick={() => handleConvertEscalationToTicket(item)}
                            disabled={updatingEscalationId === `ticket-${item.id}`}
                            className="rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {updatingEscalationId === `ticket-${item.id}` ? t('common.saving') : t('messages.convert_ticket')}
                          </button>
                        ) : (
                          <label className="flex items-center gap-2 text-xs text-gray-700">
                            {t('messages.ticket_status_label')}
                            <select
                              value={item.ticket_status}
                              onChange={(event) => handleEscalationTicketStatusChange(item, event.target.value)}
                              disabled={updatingEscalationId === `ticket-${item.id}`}
                              className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700"
                            >
                              {ESCALATION_TICKET_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>{t(option.labelKey)}</option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Messages;
