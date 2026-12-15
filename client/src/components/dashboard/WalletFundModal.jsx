import React, { useEffect, useMemo, useState } from 'react';
import { FaCheckCircle, FaTimes, FaWallet, FaHistory, FaReceipt } from 'react-icons/fa';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import BankTransferCheckout from '../BankTransferCheckout';
import VirtualAccountCheckout from '../VirtualAccountCheckout';

const TYPE_LABELS = {
  wallet_funding: 'wallet_fund.type.wallet_funding',
  rent_payment: 'wallet_fund.type.rent_payment',
  rent_refund: 'wallet_fund.type.rent_refund',
  refund: 'wallet_fund.type.refund',
  rent_savings: 'wallet_fund.type.rent_savings',
  withdrawal: 'wallet_fund.type.withdrawal',
  general: 'wallet_fund.type.general',
};

const STATUS_STYLES = {
  pending: 'bg-amber-100 text-amber-700',
  cleared: 'bg-green-100 text-green-700',
  reversed: 'bg-red-100 text-red-700',
  withdrawn: 'bg-slate-100 text-slate-600',
};

export default function WalletFundModal({
  isOpen,
  onClose,
  onSubmit,
  isLoading = false,
  userType,
  walletBalance,
  landlordWallet,
  onSwitchToWithdraw,
}) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState('');
  const [transactions, setTransactions] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [method, setMethod] = useState('');
  const [choiceOpen, setChoiceOpen] = useState(false);
  const [submitted, setSubmitted] = useState(null);
  const [walletAccount, setWalletAccount] = useState(null);
  const [walletAccountLoading, setWalletAccountLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen) return;
    setShowHistory(false);
    setMethod('');
    setChoiceOpen(false);
    setSubmitted(null);
    setWalletAccount(null);
    setHistoryLoading(true);
    api.get('/payments/wallet/transactions', { params: { limit: 20 } })
      .then((res) => setTransactions(res.data?.data || []))
      .catch(() => setTransactions([]))
      .finally(() => setHistoryLoading(false));
  }, [isOpen]);

  const selectedBalance = useMemo(() => {
    if (userType === 'tenant') return walletBalance;
    return landlordWallet?.available_to_withdraw || 0;
  }, [userType, walletBalance, landlordWallet]);

  if (!isOpen) return null;

  const presetAmounts = [1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000];

  return (
    <div className="account-modal fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b">
          <div className="flex items-center gap-3">
            <FaWallet className="text-teal-500 text-2xl" />
            <h2 className="text-lg font-bold text-gray-800">{t('wallet_fund.title', 'Fund Wallet')}</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <FaTimes className="text-xl" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5">
          {selectedBalance !== null && (
            <div className="bg-teal-50 border border-teal-200 rounded-xl px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-teal-600">{t('wallet_fund.current_balance', 'Current Balance')}</p>
                <p className="text-2xl font-bold text-teal-800">₦{Number(selectedBalance || 0).toLocaleString()}</p>
              </div>
              <FaWallet className="text-teal-400 text-3xl" />
            </div>
          )}

          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">{t('wallet_fund.select_amount', 'Select or enter amount')}</p>
            <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {presetAmounts.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmount(String(amt))}
                  className={`py-2 rounded-lg text-sm font-medium border transition-colors ${Number(amount) === amt ? 'border-teal-500 bg-teal-50 text-teal-700' : 'border-gray-200 text-gray-600 hover:border-teal-300'}`}
                >
                  ₦{amt >= 1000 ? `${amt / 1000}k` : amt.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('wallet_fund.custom_amount', 'Custom Amount (₦)')}</label>
            <input
              type="number"
              min="100"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="input w-full text-lg font-semibold"
              placeholder={t('wallet_fund.amount_placeholder', 'Enter amount e.g. 15000')}
            />
            {amount && Number(amount) >= 100 && (
              <p className="text-xs text-teal-600 mt-1">
                {t('wallet_fund.charge_notice', 'You will be charged')}{' '}
                <strong>₦{Number(amount).toLocaleString()}</strong>{' '}
                {t('wallet_fund.to_fund', 'to fund your wallet.')}
              </p>
            )}
          </div>

          <div className="flex items-start gap-2 bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-xs text-green-700">
            <FaCheckCircle className="mt-0.5 shrink-0 text-green-500" />
            <span>{t('wallet_fund.secure_notice', 'Payment is processed securely. Your wallet will be credited immediately after successful payment.')}</span>
          </div>

          {submitted ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-800">
              <p className="font-semibold">
                {submitted.automatic ? 'Wallet funded' : 'Transfer submitted for approval'}
              </p>
              <p className="mt-1">
                {submitted.automatic ? (
                  <>
                    ₦{Number(submitted.amount || 0).toLocaleString()} was added to your wallet. The receipt is
                    emailed to you.
                  </>
                ) : (
                  <>
                    Reference <span className="font-mono">{submitted.reference}</span>. A super admin confirms
                    the credit and your wallet is funded automatically — the receipt is emailed to you.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(null);
                  setMethod('');
                  onClose();
                }}
                className="mt-3 w-full rounded-xl bg-emerald-700 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Done
              </button>
            </div>
          ) : method === 'virtual_account' && walletAccount ? (
            <VirtualAccountCheckout
              mode="wallet"
              account={walletAccount}
              onCredited={(credit) =>
                setSubmitted({
                  automatic: true,
                  amount: credit?.amount,
                  reference: credit?.reference,
                })
              }
              onCancel={() => {
                setMethod('');
                setChoiceOpen(false);
              }}
            />
          ) : method === 'bank_transfer' ? (
            <BankTransferCheckout
              amount={Number(amount)}
              endpoint="/bank-transfer/wallet/proof"
              buildPayload={(payload) => ({ ...payload, amount: Number(amount) })}
              onSubmitted={(data) => setSubmitted(data)}
              onCancel={() => {
                setMethod('');
                setChoiceOpen(false);
              }}
            />
          ) : choiceOpen ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-gray-700">
                {t('wallet_fund.choose_method', 'Choose how to pay')} ₦{Number(amount).toLocaleString()}
              </p>
              <button
                type="button"
                onClick={() => {
                  setChoiceOpen(false);
                  onSubmit(amount);
                }}
                className="w-full rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-left hover:border-teal-400"
              >
                <span className="block text-sm font-semibold text-teal-900">Pay with Paystack</span>
                <span className="block text-xs text-teal-700">Card, bank account or USSD</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  setChoiceOpen(false);
                  setWalletAccountLoading(true);
                  try {
                    const response = await api.get('/virtual-accounts/wallet');
                    const data = response.data?.data;
                    if (data?.available && data.account) {
                      setWalletAccount(data.account);
                      setMethod('virtual_account');
                      return;
                    }
                  } catch (error) {
                    // Automatic accounts are optional; the manual rail still works.
                  } finally {
                    setWalletAccountLoading(false);
                  }
                  setMethod('bank_transfer');
                }}
                disabled={walletAccountLoading}
                className="w-full rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-left hover:border-indigo-400 disabled:opacity-60"
              >
                <span className="block text-sm font-semibold text-indigo-900">
                  {walletAccountLoading ? 'Preparing your account…' : 'Pay by bank transfer'}
                </span>
                <span className="block text-xs text-indigo-700">
                  Transfer into a dedicated account in your name — credited automatically
                </span>
              </button>
              <button
                type="button"
                onClick={() => setChoiceOpen(false)}
                className="w-full text-center text-xs text-gray-500 hover:text-gray-700"
              >
                {t('common.cancel', 'Cancel')}
              </button>
            </div>
          ) : (
            <div className="flex gap-3">
              <button type="button" onClick={onClose} className="btn w-full">{t('wallet_fund.cancel', 'Cancel')}</button>
              <button
                type="button"
                onClick={() => {
                  if (!amount || Number(amount) < 100) return;
                  setChoiceOpen(true);
                }}
                disabled={isLoading || !amount || Number(amount) < 100}
                className="btn btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoading
                  ? t('wallet_fund.redirecting', 'Redirecting...')
                  : `${t('wallet_fund.pay', 'Pay')} ₦${amount ? Number(amount).toLocaleString() : '0'}`}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onSwitchToWithdraw}
            className="w-full text-center text-sm text-indigo-600 hover:text-indigo-800"
          >
            {t('wallet_fund.withdraw_link', 'Need to withdraw instead? Open Withdraw Funds')}
          </button>

          {/* Wallet transaction history (real data) */}
          <div className="border-t border-gray-100 pt-4">
            <button
              type="button"
              onClick={() => setShowHistory((prev) => !prev)}
              className="flex w-full items-center justify-between text-sm font-semibold text-gray-700 hover:text-teal-700"
            >
              <span className="flex items-center gap-2">
                <FaHistory className="text-teal-500" /> {t('wallet_fund.history', 'Transaction History')}
              </span>
              <span>
                {showHistory
                  ? t('wallet_fund.hide', 'Hide')
                  : t('wallet_fund.show_count', 'Show ({{count}})', { count: transactions.length })}
              </span>
            </button>

            {showHistory && (
              <div className="mt-3 max-h-64 overflow-y-auto rounded-xl border border-gray-200">
                {historyLoading ? (
                  <p className="px-4 py-6 text-center text-sm text-gray-400">{t('wallet_fund.loading', 'Loading transactions…')}</p>
                ) : transactions.length === 0 ? (
                  <p className="px-4 py-6 text-center text-sm text-gray-400">{t('wallet_fund.no_transactions', 'No wallet transactions yet.')}</p>
                ) : (
                  transactions.map((tx) => {
                    const fee = Number(tx.metadata?.platform_fee || 0);
                    return (
                      <div key={tx.id} className="border-b border-gray-100 px-4 py-3 last:border-0">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-gray-900">
                              {t(TYPE_LABELS[tx.source] || 'wallet_fund.type.transaction', 'Transaction')}
                            </p>
                            <p className="truncate text-xs text-gray-500">
                              {new Date(tx.created_at).toLocaleString()}
                              {tx.reference ? ` • ${tx.reference}` : ''}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className={`text-sm font-bold ${tx.type === 'credit' ? 'text-green-600' : 'text-red-600'}`}>
                              {tx.type === 'credit' ? '+' : '−'}₦{Number(tx.amount).toLocaleString()}
                            </p>
                            <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLES[tx.status] || 'bg-gray-100 text-gray-600'}`}>
                              {tx.status}
                            </span>
                            {tx.payment_id && (
                              <button
                                type="button"
                                onClick={() => navigate(`/payment-history?payment=${tx.payment_id}`)}
                                className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-teal-600 hover:text-teal-800"
                              >
                                <FaReceipt /> {t('wallet_fund.view_receipt', 'View Receipt')}
                              </button>
                            )}
                          </div>
                        </div>
                        {fee > 0 && (
                          <p className="mt-1 text-xs text-gray-500">
                            {t('wallet_fund.fee_deducted', 'Platform fee deducted: ₦{{fee}}', { fee: fee.toLocaleString() })}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
