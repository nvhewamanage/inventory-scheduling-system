import { useState } from 'react';
import { Button, ErrorBox, Field, Input, Modal, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

export function ChangePasswordModal({ open, onClose, forced }: { open: boolean; onClose: () => void; forced?: boolean }) {
  const { refresh } = useAuth();
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = confirm.length > 0 && next !== confirm;

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.post('/auth/change-password', { currentPassword: cur, newPassword: next });
      toast.ok('Password changed');
      setCur(''); setNext(''); setConfirm('');
      await refresh();
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={forced ? () => {} : onClose} title={forced ? 'Set a new password' : 'Change password'}
      description={forced ? 'Your account uses a temporary password. Choose your own before continuing.' : undefined}
      size="sm"
      footer={<>
        {!forced && <Button variant="secondary" onClick={onClose}>Cancel</Button>}
        <Button onClick={save} loading={busy} disabled={!cur || next.length < 8 || mismatch}>Save password</Button>
      </>}
    >
      <div className="space-y-3">
        <Field label="Current password"><Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" /></Field>
        <Field label="New password" hint="At least 8 characters, with a letter and a number."><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></Field>
        <Field label="Confirm new password" error={mismatch ? 'Passwords do not match' : undefined}><Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></Field>
        <ErrorBox error={err} />
      </div>
    </Modal>
  );
}
