import type { PublishCheck } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, Share, StyleSheet, View } from "react-native";
import {
  useOrganization,
  usePublication,
  useSetPublication,
} from "@/features/organizations";
import { QrCode, qrSvg } from "@/features/QrCode";
import { goBack } from "@/features/session";
import { shareUrl } from "@/lib/config";
import {
  Banner,
  Button,
  colors,
  fonts,
  Icon,
  LoadError,
  radius,
  Screen,
  ScreenHeader,
  space,
  Tag,
  Text,
} from "@/ui";

const LABEL: Record<PublishCheck, { title: string; hint: string; go: string }> =
  {
    address: {
      title: "Endereço",
      hint: "Rua e cidade, para o cliente saber onde ir.",
      go: "/mais/configuracoes",
    },
    services: {
      title: "Serviços",
      hint: "Pelo menos um serviço ativo.",
      go: "/mais/servicos",
    },
    barbers: {
      title: "Profissionais",
      hint: "Alguém que aceite agendamento online e faça um serviço.",
      go: "/equipe",
    },
    business_hours: {
      title: "Horário de funcionamento",
      hint: "Dias e horas em que a barbearia atende.",
      go: "/mais/horarios",
    },
    location: {
      title: "Localização no mapa",
      hint: "Opcional. Sem ela, a barbearia não aparece em “Perto de você”.",
      go: "/mais/configuracoes",
    },
  };

/** Página de agendamento: o que falta, publicar/tirar do ar e compartilhar o link (ADR-048). */
export default function BookingPage() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const pub = usePublication(orgId);
  const set = useSetPublication(orgId);
  const [msg, setMsg] = useState<{
    tone: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const owner = org.data?.myRole === "owner";
  const p = pub.data;
  const link = p ? shareUrl(p.slug) : "";

  async function toggle(published: boolean) {
    setMsg(null);
    try {
      await set.mutateAsync(published);
      setMsg(
        published
          ? {
              tone: "success",
              text: "Página publicada. Compartilhe o link com seus clientes.",
            }
          : {
              tone: "info",
              text: "Página fora do ar. Os horários já marcados continuam valendo.",
            },
      );
    } catch (e) {
      setMsg({
        tone: "error",
        text: e instanceof Error ? e.message : "Não foi possível alterar.",
      });
    }
  }

  async function share() {
    setMsg(null);
    const text = `Agende seu horário na ${org.data?.name ?? "barbearia"}: ${link}`;
    if (Platform.OS !== "web") {
      await Share.share({ message: text });
      return;
    }
    const nav = typeof navigator !== "undefined" ? navigator : undefined;
    try {
      if (nav?.share)
        await nav.share({ title: org.data?.name, text, url: link });
      else {
        await nav?.clipboard.writeText(link);
        setMsg({ tone: "success", text: "Link copiado." });
      }
    } catch {
      /* compartilhamento cancelado */
    }
  }

  /** Cartaz para imprimir e deixar no balcão (web). */
  function printPoster() {
    const name = (org.data?.name ?? "").replace(
      /[&<>"']/g,
      (c) => `&#${c.charCodeAt(0)};`,
    );
    const w = window.open("", "_blank");
    if (!w)
      return setMsg({
        tone: "error",
        text: "O navegador bloqueou a janela. Permita pop-ups para imprimir.",
      });
    w.document.write(
      `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${name} · QR code</title><style>body{font-family:system-ui,sans-serif;text-align:center;padding:48px;color:#15171c}h1{font-size:32px;margin:0 0 8px}p{font-size:20px;margin:0 0 32px}small{display:block;margin-top:24px;font-size:14px;color:#5c5850}</style></head><body><h1>${name}</h1><p>Aponte a câmera e agende seu horário</p>${qrSvg(link, 420)}<small>${link}</small><script>window.onload=()=>window.print()</script></body></html>`,
    );
    w.document.close();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setMsg({ tone: "success", text: "Link copiado." });
    } catch {
      setMsg({
        tone: "error",
        text: "Não deu para copiar. Selecione o link e copie.",
      });
    }
  }

  return (
    <Screen>
      <ScreenHeader
        title="Página de agendamento"
        eyebrow={org.data?.name}
        onBack={() => goBack(`/barbearia/${orgId}/mais`)}
        backLabel="Voltar para Mais"
      />
      {pub.isError ? (
        <LoadError
          error={pub.error}
          fallback="Não foi possível carregar a página de agendamento."
          onRetry={() => void pub.refetch()}
        />
      ) : null}
      {pub.isPending ? <Text>Carregando…</Text> : null}
      {p ? (
        <>
          <View style={styles.status}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text variant="label">Situação</Text>
              <Text
                style={{
                  fontFamily: fonts.display,
                  fontSize: 22,
                  color: colors.text,
                }}
                testID="publication-status"
              >
                {p.isPublished ? "No ar" : "Fora do ar"}
              </Text>
              <Text variant="small">
                {p.isPublished
                  ? "Clientes podem ver e marcar horário."
                  : p.ready
                    ? "Tudo pronto para publicar."
                    : "Complete os itens abaixo para publicar."}
              </Text>
            </View>
            <Tag tone={p.isPublished ? "accent" : "neutral"}>
              {p.isPublished ? "Publicada" : "Rascunho"}
            </Tag>
          </View>

          {msg ? (
            <Banner tone={msg.tone} testID="publication-msg">
              {msg.text}
            </Banner>
          ) : null}

          {p.isPublished ? (
            <View style={styles.box}>
              <Text variant="label">Link para seus clientes</Text>
              <Text
                selectable
                testID="share-link"
                style={{ color: colors.text, fontWeight: "600" }}
              >
                {link}
              </Text>
              <Text variant="small">
                No WhatsApp e nas redes o link aparece com o nome da barbearia.
              </Text>
              <View
                style={{
                  alignItems: "center",
                  gap: space.sm,
                  paddingVertical: space.sm,
                }}
              >
                <QrCode value={link} size={200} testID="qr-code" />
                <Text variant="small" style={{ textAlign: "center" }}>
                  Para o balcão ou o espelho: o cliente aponta a câmera e
                  agenda.
                </Text>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  gap: space.sm,
                  flexWrap: "wrap",
                }}
              >
                <Button
                  testID="share"
                  label="Compartilhar"
                  onPress={() => void share()}
                />
                {Platform.OS === "web" ? (
                  <Button
                    testID="copy-link"
                    variant="secondary"
                    label="Copiar link"
                    onPress={() => void copy()}
                  />
                ) : null}
                {Platform.OS === "web" ? (
                  <Button
                    testID="print-qr"
                    variant="secondary"
                    label="Imprimir QR code"
                    onPress={printPoster}
                  />
                ) : null}
              </View>
            </View>
          ) : null}

          <View style={{ gap: space.sm }}>
            <Text variant="label">O que a página precisa</Text>
            <View
              style={{ borderRadius: radius.lg, overflow: "hidden", gap: 1 }}
            >
              {p.checks.map((c) => {
                const l = LABEL[c.key];
                return (
                  <Pressable
                    key={c.key}
                    testID={`check-${c.key}`}
                    role="link"
                    aria-label={`${l.title}: ${c.ok ? "pronto" : "pendente"}`}
                    onPress={() =>
                      router.push(`/barbearia/${orgId}${l.go}` as never)
                    }
                    style={({ pressed }) => [
                      styles.row,
                      pressed && { backgroundColor: colors.surfaceRaised },
                    ]}
                  >
                    <View
                      style={[
                        styles.dot,
                        c.ok ? styles.dotOk : !c.required && styles.dotOptional,
                      ]}
                    >
                      {c.ok ? (
                        <Icon name="check" size={14} color={colors.bg} />
                      ) : null}
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: colors.text, fontWeight: "600" }}>
                        {l.title}
                      </Text>
                      <Text variant="small">{c.ok ? "Pronto" : l.hint}</Text>
                    </View>
                    <Icon name="chevron" size={16} color={colors.textSoft} />
                  </Pressable>
                );
              })}
            </View>
          </View>

          {owner ? (
            p.isPublished ? (
              <Button
                testID="unpublish"
                variant="ghost"
                label="Tirar do ar"
                loading={set.isPending}
                onPress={() => void toggle(false)}
              />
            ) : (
              <Button
                testID="publish"
                label="Publicar página"
                disabled={!p.ready}
                loading={set.isPending}
                onPress={() => void toggle(true)}
              />
            )
          ) : (
            <Banner tone="info">
              Só o proprietário publica ou tira a página do ar.
            </Banner>
          )}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  box: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    backgroundColor: colors.surface,
    minHeight: 64,
  },
  dot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.lineStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  dotOk: { backgroundColor: colors.accent, borderColor: colors.accent },
  dotOptional: { borderStyle: "dashed" },
});
