import { useState } from 'react';
import { t } from '../i18n/index.js';

export type CloudCredentialKind = 'aws' | 'google';

/** Field names of the stored credential: the backend reads this JSON as the connection's key. */
const EMPTY_AWS = { access_key_id: '', secret_access_key: '', session_token: '', role_arn: '' };
type AwsField = keyof typeof EMPTY_AWS;
const REQUIRED_AWS: readonly AwsField[] = ['access_key_id', 'secret_access_key'];
const AWS_PLACEHOLDERS: Partial<Record<AwsField, string>> = {
  access_key_id: 'AKIA...',
  role_arn: 'arn:aws:iam::123456789012:role/thinker',
};

function serviceAccountProject(text: string): string | null {
  try {
    const key = JSON.parse(text) as { type?: unknown; project_id?: unknown; private_key?: unknown };
    return key.type === 'service_account' &&
      typeof key.project_id === 'string' &&
      typeof key.private_key === 'string'
      ? key.project_id
      : null;
  } catch {
    return null;
  }
}

interface Props {
  kind: CloudCredentialKind;
  disabled?: boolean;
  /** The credential as the API takes it, '' while incomplete; `projectId` for Google keys. */
  onChange: (credential: string, projectId?: string) => void;
}

/** The fields of a credential that signs requests or mints tokens, in place of an API key. */
export default function CloudCredentialFields({ kind, disabled, onChange }: Props) {
  const [aws, setAws] = useState(EMPTY_AWS);
  const [json, setJson] = useState('');

  if (kind === 'google') {
    const project = serviceAccountProject(json);
    return (
      <>
        <label className="label mt-2" htmlFor="cloud-service-account">
          {t('providerSetup.cloud.serviceAccount')}
        </label>
        <textarea
          id="cloud-service-account"
          className="field provider-detail__input--masked font-mono"
          rows={5}
          autoComplete="off"
          spellCheck={false}
          // i18n-ignore: key file sample
          placeholder='{ "type": "service_account", ... }'
          value={json}
          disabled={disabled}
          aria-invalid={json.trim() && !project ? true : undefined}
          onChange={(e) => {
            const text = e.currentTarget.value;
            setJson(text);
            const projectId = serviceAccountProject(text);
            onChange(projectId ? text : '', projectId ?? undefined);
          }}
        />
        {json.trim() && !project ? (
          <p className="mt-1 text-xs text-danger" role="alert">
            {t('providerSetup.cloud.serviceAccountInvalid')}
          </p>
        ) : (
          <p className="hint">{t('providerSetup.cloud.serviceAccountHint')}</p>
        )}
      </>
    );
  }

  const update = (field: AwsField, value: string) => {
    const next = { ...aws, [field]: value.replace(/\s/g, '') };
    setAws(next);
    const complete = REQUIRED_AWS.every((name) => next[name]);
    const filled = Object.fromEntries(Object.entries(next).filter(([, v]) => v));
    onChange(complete ? JSON.stringify({ type: 'aws_access_key', ...filled }) : '');
  };
  const secret = (field: AwsField) => field === 'secret_access_key' || field === 'session_token';

  return (
    <>
      {(Object.keys(EMPTY_AWS) as AwsField[]).map((field) => (
        <div key={field}>
          <label className="label mt-2" htmlFor={`cloud-${field}`}>
            {t(`providerSetup.cloud.${field}`)}
          </label>
          <input
            id={`cloud-${field}`}
            className={`field font-mono${secret(field) ? ' provider-detail__input--masked' : ''}`}
            type={secret(field) ? 'password' : 'text'}
            autoComplete={secret(field) ? 'new-password' : 'off'}
            placeholder={AWS_PLACEHOLDERS[field]}
            value={aws[field]}
            disabled={disabled}
            onChange={(e) => update(field, e.currentTarget.value)}
          />
        </div>
      ))}
      <p className="hint">{t('providerSetup.cloud.awsHint')}</p>
    </>
  );
}
