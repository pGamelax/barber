import { Link } from "expo-router";
import { View } from "react-native";
import { unregisterPush } from "@/features/push";
import { authClient } from "@/lib/auth-client";
import { Avatar, Button, colors, radius, Screen, ScreenHeader, space, Text } from "@/ui";

export default function Account() {
  const { data: session } = authClient.useSession();
  return (
    <Screen>
      <ScreenHeader title="Conta" />
      {session ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface }}>
            <Avatar name={session.user.name} size={56} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: "700", fontSize: 17, color: colors.text }} testID="account-name">
                {session.user.name}
              </Text>
              <Text variant="small">{session.user.email}</Text>
            </View>
          </View>
          <Button testID="signout" variant="secondary" label="Sair" onPress={() => void unregisterPush().then(() => authClient.signOut())} />
        </>
      ) : (
        <>
          <Text>Entre para agendar e acompanhar seus horários em qualquer barbearia.</Text>
          <Link href="/entrar" asChild>
            <Button testID="go-signin" label="Entrar" />
          </Link>
          <Link href="/criar-conta" asChild>
            <Button variant="secondary" label="Criar conta" />
          </Link>
        </>
      )}
    </Screen>
  );
}
