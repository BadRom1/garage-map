import { Tabs } from 'expo-router';
import { TabBar, type TabName } from '../../ui/components/TabBar';

export default function TabsLayout() {
  return (
    <Tabs backBehavior="firstRoute" screenOptions={{ headerShown: false }} tabBar={({ state }) => <TabBar active={state.routes[state.index].name as TabName} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="projets" />
      <Tabs.Screen name="garage" />
      <Tabs.Screen name="ajouter" />
      <Tabs.Screen name="racheter" />
    </Tabs>
  );
}
