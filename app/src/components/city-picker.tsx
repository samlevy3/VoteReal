import { Alert } from 'react-native';

import { useSession } from '@/lib/session';

import { Chips } from './ui';

export function CityPicker() {
  const { jurisdictions, city, updateProfile } = useSession();
  if (jurisdictions.length < 2) return null;
  return (
    <Chips
      options={jurisdictions.map((j) => ({ value: j.id, label: j.name }))}
      value={city?.id}
      onChange={(id) => updateProfile({ jurisdiction_id: id, district_id: null }).catch((e) => Alert.alert('Could not switch city', e.message))}
    />
  );
}
