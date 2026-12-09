'use client';

import { useId, useState } from 'react';
import { Button, Chip, Group, Modal, Stack, Text, Textarea } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { iceOptions, maxDraftNoteLength, type DraftLine, type IceOption } from '../../pos-view';

type ItemOptionsDialogProps = {
  line: DraftLine | null;
  onClose: () => void;
  onApply: (key: number, ice: IceOption, note: string) => void;
};

/** BH03Options "Tùy chọn món": ice chips and a preparation note, written to the line note (D4). */
export function ItemOptionsDialog({ line, onClose, onApply }: ItemOptionsDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal
      opened={line !== null}
      onClose={onClose}
      size={640}
      centered
      title={line ? t('orders.pos.options.title', { name: line.name }) : ''}
      closeButtonProps={{ 'aria-label': t('orders.close') }}
    >
      {line && <OptionsForm key={line.key} line={line} onClose={onClose} onApply={onApply} />}
    </Modal>
  );
}

function OptionsForm({ line, onClose, onApply }: { line: DraftLine } & Omit<ItemOptionsDialogProps, 'line'>) {
  const { t } = useTranslation();
  const [ice, setIce] = useState<IceOption>(line.ice);
  const [note, setNote] = useState(line.note);
  // One name groups the radio inputs, so arrow keys move between the ice choices.
  const iceGroup = useId();
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Text size="sm" fw={500} id={`${iceGroup}-label`}>{t('orders.pos.options.ice')}</Text>
        <Chip.Group multiple={false} value={ice} onChange={(value) => setIce(value as IceOption)}>
          <Group gap="xs" role="radiogroup" aria-labelledby={`${iceGroup}-label`}>
            {iceOptions.map((option) => <Chip key={option} value={option} name={iceGroup} size="sm">{t(`orders.ice.${option}`)}</Chip>)}
          </Group>
        </Chip.Group>
      </Stack>
      <Textarea
        label={t('orders.pos.options.note')}
        value={note}
        maxLength={maxDraftNoteLength}
        autosize
        minRows={2}
        onChange={(event) => setNote(event.currentTarget.value)}
      />
      <Group justify="flex-end" gap="sm">
        <Button variant="default" size="sm" onClick={onClose}>{t('orders.close')}</Button>
        <Button size="sm" onClick={() => onApply(line.key, ice, note)}>{t('orders.pos.options.apply')}</Button>
      </Group>
    </Stack>
  );
}
