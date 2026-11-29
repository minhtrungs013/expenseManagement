import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { Platform, StyleSheet, View, type TextProps } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { addMonths, formatDate, formatMonth, formatPeriod, fromISODate, shiftPeriod, toISODate, type Period, type PeriodMode } from '@/domain/dates';
import { formatMoney, formatSigned } from '@/domain/money';
import type { AccountType, ISODate, Transaction } from '@/domain/types';
import { useData } from '@/state/DataProvider';
import { useColors } from '@/theme/ThemeProvider';

import { PressableScale, useCountUp } from './motion';
import { Button, CategoryIcon, IconBadge, IconButton, Ionicons, Row, Segmented, SelectField, Sheet, Txt, type IconName } from './ui';

export const ACCOUNT_TYPES: { value: AccountType; label: string; icon: IconName }[] = [
  { value: 'cash', label: 'Tiền mặt', icon: 'cash-outline' },
  { value: 'bank', label: 'Ngân hàng', icon: 'business-outline' },
  { value: 'ewallet', label: 'Ví điện tử', icon: 'wallet-outline' },
  { value: 'credit', label: 'Thẻ tín dụng', icon: 'card-outline' },
  { value: 'investment', label: 'Đầu tư', icon: 'trending-up-outline' },
  { value: 'other', label: 'Khác', icon: 'ellipsis-horizontal-circle-outline' },
];

export function accountTypeMeta(type: AccountType) {
  return ACCOUNT_TYPES.find((t) => t.value === type) ?? ACCOUNT_TYPES[5];
}

/** Signed amount from the user's point of view; transfers are neutral (0 sign). */
export function txSign(tx: Transaction): 1 | -1 | 0 {
  return tx.type === 'income' ? 1 : tx.type === 'expense' ? -1 : 0;
}

function openTransaction(id: number) {
  router.push({ pathname: '/transaction', params: { id } });
}

/**
 * One transaction line; tapping opens it for editing. Memoized so long lists only re-render changed rows.
 * With `accountId`, transfers are signed from that account's side (in = +, out = −).
 */
export const TransactionRow = memo(function TransactionRow({ tx, accountId }: { tx: Transaction; accountId?: number }) {
  const c = useColors();
  const { categoryById, accountById } = useData();

  let title: string;
  let subtitle: string;
  let icon;
  if (tx.type === 'transfer') {
    const from = accountById.get(tx.fromAccountId!)?.name ?? '?';
    const to = accountById.get(tx.toAccountId!)?.name ?? '?';
    title = tx.note || 'Chuyển tiền';
    subtitle = `${from} → ${to}`;
    icon = <IconBadge name="swap-horizontal" color={c.transfer} />;
  } else {
    const cat = categoryById.get(tx.categoryId!);
    title = tx.note || cat?.name || '?';
    subtitle = tx.note ? `${cat?.name ?? '?'} · ${accountById.get(tx.accountId!)?.name ?? '?'}` : (accountById.get(tx.accountId!)?.name ?? '?');
    icon = <CategoryIcon icon={cat?.icon ?? '📦'} color={cat?.color ?? '#64748B'} />;
  }

  const sign = tx.type === 'transfer' && accountId != null ? (tx.toAccountId === accountId ? 1 : -1) : txSign(tx);
  const amountText = sign === 0 ? formatSigned(tx.amount).replace('+', '') : formatSigned(sign * tx.amount);
  const amountColor = tx.type === 'transfer' ? c.transfer : sign > 0 ? c.income : c.text;

  return (
    <PressableScale onPress={() => openTransaction(tx.id)} scaleTo={0.98} style={styles.txRow}>
      {icon}
      <View style={{ flex: 1 }}>
        <Txt numberOfLines={1} style={{ fontWeight: '600' }}>
          {title}
        </Txt>
        <Txt variant="small" numberOfLines={1}>
          {subtitle}
        </Txt>
      </View>
      <Txt style={{ fontWeight: '700' }} color={amountColor}>
        {amountText}
      </Txt>
    </PressableScale>
  );
});

export function MonthSwitcher({ year, month, onChange }: { year: number; month: number; onChange: (y: number, m: number) => void }) {
  const go = (delta: number) => {
    const n = addMonths(year, month, delta);
    onChange(n.year, n.month);
  };
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <IconButton name="chevron-back" onPress={() => go(-1)} filled />
      <Animated.View key={`${year}-${month}`} entering={FadeIn.duration(250)}>
        <Txt variant="h2">{formatMonth(year, month)}</Txt>
      </Animated.View>
      <IconButton name="chevron-forward" onPress={() => go(1)} filled />
    </Row>
  );
}

const PERIOD_MODES: { value: PeriodMode; label: string }[] = [
  { value: 'month', label: 'Theo tháng' },
  { value: 'year', label: 'Theo năm' },
];

/** Month/year toggle plus arrows to step through periods. */
export function PeriodSwitcher({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <>
      <Segmented options={PERIOD_MODES} value={value.mode} onChange={(mode) => onChange({ ...value, mode })} />
      <Row style={{ justifyContent: 'space-between' }}>
        <IconButton name="chevron-back" onPress={() => onChange(shiftPeriod(value, -1))} filled />
        <Animated.View key={formatPeriod(value)} entering={FadeIn.duration(250)}>
          <Txt variant="h2">{formatPeriod(value)}</Txt>
        </Animated.View>
        <IconButton name="chevron-forward" onPress={() => onChange(shiftPeriod(value, 1))} filled />
      </Row>
    </>
  );
}

export function DateField({ value, onChange, placeholder = 'Chọn ngày' }: { value: ISODate | null; onChange: (d: ISODate) => void; placeholder?: string }) {
  const c = useColors();
  const [iosOpen, setIosOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(value ? fromISODate(value) : new Date());

  const open = () => {
    const current = value ? fromISODate(value) : new Date();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: current,
        mode: 'date',
        onValueChange: (_e, date) => onChange(toISODate(date)),
      });
    } else {
      setDraft(current);
      setIosOpen(true);
    }
  };

  return (
    <>
      <SelectField
        value={value ? formatDate(value) : undefined}
        placeholder={placeholder}
        onPress={open}
        left={<Ionicons name="calendar-outline" size={18} color={c.textMuted} />}
      />
      {Platform.OS === 'ios' && (
        <Sheet visible={iosOpen} onClose={() => setIosOpen(false)} title="Chọn ngày">
          <DateTimePicker
            value={draft}
            mode="date"
            display="inline"
            locale="vi-VN"
            accentColor={c.primary}
            themeVariant={c.dark ? 'dark' : 'light'}
            onValueChange={(_e, date) => setDraft(date)}
          />
          <Button
            title="Xong"
            onPress={() => {
              onChange(toISODate(draft));
              setIosOpen(false);
            }}
          />
        </Sheet>
      )}
    </>
  );
}

/** Groups a sorted transaction list into day sections. */
export function groupByDay(txs: Transaction[]): { date: ISODate; items: Transaction[]; net: number }[] {
  const groups: { date: ISODate; items: Transaction[]; net: number }[] = [];
  for (const tx of txs) {
    let g = groups[groups.length - 1];
    if (!g || g.date !== tx.date) {
      g = { date: tx.date, items: [], net: 0 };
      groups.push(g);
    }
    g.items.push(tx);
    g.net += txSign(tx) * tx.amount;
  }
  return groups;
}

type MoneyTextProps = TextProps & { value: number; signed?: boolean; variant?: 'display' | 'title' | 'h2' | 'body'; color?: string };

function CountingMoney({ value, signed, ...rest }: MoneyTextProps) {
  const v = useCountUp(value);
  return <Txt {...rest}>{signed ? formatSigned(v) : formatMoney(v)}</Txt>;
}

/**
 * Money text. With `animate`, it counts to new values — reserve that for one headline number per
 * screen; counting re-renders ~30×/s, so many of them at once makes the app stutter.
 */
export function AnimatedMoney({ animate = false, ...props }: MoneyTextProps & { animate?: boolean }) {
  if (animate) return <CountingMoney {...props} />;
  const { value, signed, ...rest } = props;
  return <Txt {...rest}>{signed ? formatSigned(value) : formatMoney(value)}</Txt>;
}

const styles = StyleSheet.create({
  txRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, minHeight: 60 },
});
