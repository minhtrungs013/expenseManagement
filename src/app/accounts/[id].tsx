import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Platform, StyleSheet, View } from 'react-native';

import { accountTypeMeta, AnimatedMoney, PeriodSwitcher, TransactionRow } from '@/components/finance';
import { Button, Card, Divider, EmptyState, IconBadge, IconButton, Ionicons, Row, Txt } from '@/components/ui';
import { accountDelta, accountFlow } from '@/domain/calc';
import { currentPeriod, formatDayHeader, inRange, periodRange, type Period } from '@/domain/dates';
import { formatSigned } from '@/domain/money';
import type { Transaction } from '@/domain/types';
import { useData } from '@/state/DataProvider';
import { closeScreen } from '@/state/nav';
import { useColors } from '@/theme/ThemeProvider';

interface Day {
  date: string;
  /** Change of this account's balance on that day. */
  net: number;
  items: Transaction[];
}

/** One account's balance, money in/out for a month or year, and its transactions. */
export default function AccountDetailScreen() {
  const { ready } = useData();
  return ready ? <AccountDetail /> : null;
}

function AccountDetail() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { accounts, transactions, balances } = useData();
  const account = accounts.find((a) => a.id === Number(id));
  const [period, setPeriod] = useState<Period>(currentPeriod);

  // Deleted from the edit screen → nothing left to show.
  useEffect(() => {
    if (!account) closeScreen();
  }, [account]);

  const accountId = account?.id ?? -1;
  const range = useMemo(() => periodRange(period), [period]);
  const flow = useMemo(() => accountFlow(transactions, accountId, range), [transactions, accountId, range]);
  // Transactions come newest first, so days are already in order.
  const days = useMemo(() => {
    const out: Day[] = [];
    for (const tx of transactions) {
      if (!inRange(tx.date, range)) continue;
      const delta = accountDelta(tx, accountId);
      if (delta === 0) continue;
      let d = out[out.length - 1];
      if (!d || d.date !== tx.date) {
        d = { date: tx.date, net: 0, items: [] };
        out.push(d);
      }
      d.items.push(tx);
      d.net += delta;
    }
    return out;
  }, [transactions, accountId, range]);

  if (!account) return null;
  const balance = balances.get(account.id) ?? 0;
  const meta = accountTypeMeta(account.type);
  const addTx = () => router.push({ pathname: '/transaction', params: { type: 'expense', accountId: account.id } });

  const header = (
    <View style={{ gap: 12, marginBottom: 4 }}>
      <Card style={{ gap: 4 }}>
        <Row gap={12}>
          <IconBadge name={meta.icon} color={c.link} bg={c.primarySoft} />
          <View style={{ flex: 1 }}>
            <Txt style={{ fontWeight: '700' }} numberOfLines={1}>
              {account.name}
            </Txt>
            <Row gap={4}>
              {account.isSavings && <Ionicons name="lock-closed" size={11} color={c.income} />}
              <Txt variant="small">
                {meta.label}
                {account.isSavings ? ' · Tiết kiệm' : ''}
                {account.isActive ? '' : ' · Đã lưu trữ'}
              </Txt>
            </Row>
          </View>
        </Row>
        <Txt variant="muted" style={{ marginTop: 10 }}>
          Số dư hiện tại
        </Txt>
        <AnimatedMoney animate value={balance} variant="title" color={balance < 0 ? c.expense : c.text} numberOfLines={1} adjustsFontSizeToFit />
      </Card>

      <PeriodSwitcher value={period} onChange={setPeriod} />

      <Card style={{ gap: 12 }}>
        <Row gap={10}>
          <FlowStat icon="arrow-down" label="Thu" value={flow.income} color={c.income} />
          <FlowStat icon="arrow-up" label="Chi" value={flow.expense} color={c.expense} />
        </Row>
        <Row gap={10}>
          <FlowStat icon="enter-outline" label="Chuyển vào" value={flow.transferIn} color={c.transfer} />
          <FlowStat icon="exit-outline" label="Chuyển ra" value={flow.transferOut} color={c.transfer} />
        </Row>
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="muted">Thay đổi số dư</Txt>
          <AnimatedMoney value={flow.net} signed style={{ fontWeight: '800', fontSize: 17 }} color={flow.net >= 0 ? c.income : c.expense} />
        </Row>
      </Card>
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: account.name,
          headerRight: () => <IconButton name="create-outline" onPress={() => router.push({ pathname: '/accounts/edit', params: { id: account.id } })} />,
        }}
      />
      <FlatList
        data={days}
        keyExtractor={(d) => d.date}
        style={{ flex: 1, backgroundColor: c.bg }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 4 }}
        showsVerticalScrollIndicator={false}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={9}
        removeClippedSubviews={Platform.OS === 'android'}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <View>
            <Row style={styles.dayHeader}>
              <Txt variant="label">{formatDayHeader(item.date)}</Txt>
              <Txt variant="small" style={{ fontWeight: '700' }} color={item.net > 0 ? c.income : c.textMuted}>
                {formatSigned(item.net)}
              </Txt>
            </Row>
            <Card style={{ paddingVertical: 2 }}>
              {item.items.map((tx, i) => (
                <View key={tx.id}>
                  {i > 0 && <Divider inset={52} />}
                  <TransactionRow tx={tx} accountId={account.id} />
                </View>
              ))}
            </Card>
          </View>
        )}
        ListEmptyComponent={
          <Card>
            <EmptyState
              icon="receipt-outline"
              title="Chưa có giao dịch"
              message={`Tài khoản này không có giao dịch nào trong ${period.mode === 'year' ? 'năm' : 'tháng'} này.`}
              action={account.isActive ? 'Thêm giao dịch' : undefined}
              onAction={addTx}
            />
          </Card>
        }
        ListFooterComponent={account.isActive && days.length > 0 ? <Button title="Thêm giao dịch cho tài khoản này" icon="add" variant="secondary" onPress={addTx} style={{ marginTop: 12 }} /> : null}
      />
    </>
  );
}

function FlowStat({ icon, label, value, color }: { icon: 'arrow-down' | 'arrow-up' | 'enter-outline' | 'exit-outline'; label: string; value: number; color: string }) {
  const c = useColors();
  return (
    <View style={[styles.stat, { backgroundColor: c.cardAlt }]}>
      <Row gap={6}>
        <Ionicons name={icon} size={14} color={color} />
        <Txt variant="small" style={{ fontWeight: '600' }}>
          {label}
        </Txt>
      </Row>
      <AnimatedMoney value={value} color={color} style={{ fontWeight: '800', fontSize: 16, marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit />
    </View>
  );
}

const styles = StyleSheet.create({
  dayHeader: { justifyContent: 'space-between', paddingHorizontal: 4, paddingTop: 12, paddingBottom: 6 },
  stat: { flex: 1, borderRadius: 14, padding: 12 },
});
