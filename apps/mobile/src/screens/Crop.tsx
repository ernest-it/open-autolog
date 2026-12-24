import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, PanResponder, Pressable, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { CARD_PHOTO_ASPECT, CropMath, cropOf, placePhoto, type Attachment } from '@open-autolog/shared';
import { useLocalFile } from '../files';
import { useNav } from '../nav';
import { useStore } from '../state';
import { useTheme } from '../ui';

/** A vehicle's photo in a 16:9 box, showing the part chosen on the crop screen. */
export function CroppedPhoto({ photo, radius = 0 }: { photo: Attachment; radius?: number }) {
  const t = useTheme();
  const uri = useLocalFile(photo);
  const [width, setWidth] = useState(0);
  const height = width / CARD_PHOTO_ASPECT;
  const p = placePhoto(photo.width ?? 0, photo.height ?? 0, width, height, cropOf(photo));
  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ aspectRatio: CARD_PHOTO_ASPECT, overflow: 'hidden', backgroundColor: t.raised, borderRadius: radius }}>
      {uri && width > 0 ? (
        photo.width && photo.height ? (
          <Image source={{ uri }} style={{ position: 'absolute', left: p.left, top: p.top, width: p.width, height: p.height }} />
        ) : (
          <Image source={{ uri }} resizeMode="cover" style={{ width, height }} />
        )
      ) : null}
    </View>
  );
}

type Touch = { x: number; y: number };
const touchesOf = (e: GestureResponderEvent): Touch[] => e.nativeEvent.touches.map((p) => ({ x: p.pageX, y: p.pageY }));

/**
 * Choose which part of a photo the card shows. A fixed frame in the card's shape stays put;
 * the photo is dragged and pinched behind it. The photo file itself is never changed.
 */
export function CropScreen({ attachmentId }: { attachmentId: string }) {
  const t = useTheme();
  const nav = useNav();
  const store = useStore();
  const photo = store.get('attachments', attachmentId);
  const uri = useLocalFile(photo);
  const math = useRef<CropMath | null>(null);
  const origin = useRef<Touch>({ x: 0, y: 0 });
  const last = useRef<Touch[]>([]);
  const [, redraw] = useState(0);
  const draw = () => redraw((n) => n + 1);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          // Touches are tracked in screen coordinates; this is where the area starts on screen.
          // (Everything inside ignores touches, so the first touch is measured against the area itself.)
          origin.current = { x: e.nativeEvent.pageX - e.nativeEvent.locationX, y: e.nativeEvent.pageY - e.nativeEvent.locationY };
          last.current = touchesOf(e);
        },
        onPanResponderMove: (e) => {
          const m = math.current;
          const now = touchesOf(e);
          const before = last.current;
          last.current = now;
          // A finger was added or lifted: start measuring again from here, so nothing jumps.
          if (!m || now.length !== before.length || now.length === 0) return;
          if (now.length === 1) {
            m.pan(now[0]!.x - before[0]!.x, now[0]!.y - before[0]!.y);
          } else {
            const mid = (p: Touch[]) => ({ x: (p[0]!.x + p[1]!.x) / 2, y: (p[0]!.y + p[1]!.y) / 2 });
            const gap = (p: Touch[]) => Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y);
            const a = mid(before);
            const b = mid(now);
            if (gap(before) > 0) m.zoom(gap(now) / gap(before), b.x - origin.current.x, b.y - origin.current.y);
            m.pan(b.x - a.x, b.y - a.y);
          }
          draw();
        },
        onPanResponderRelease: () => {
          last.current = [];
        },
        onPanResponderTerminate: () => {
          last.current = [];
        },
      }),
    [],
  );

  if (!photo || !photo.width || !photo.height) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0B0B0D', alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
        <Text style={{ color: '#BBBBBB', textAlign: 'center' }}>This photo is no longer here.</Text>
        <BarButton title="Back" onPress={nav.pop} />
      </View>
    );
  }

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width < 2 || height < 2) return;
    const first = !math.current;
    const m = (math.current ??= new CropMath(photo.width!, photo.height!));
    m.layout(width, height, 24, CARD_PHOTO_ASPECT, first ? cropOf(photo) : m.crop());
    draw();
  };

  const m = math.current;
  const dim = { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.69)' } as const;
  return (
    <View style={{ flex: 1, backgroundColor: '#0B0B0D' }}>
      <Text style={{ color: '#BBBBBB', textAlign: 'center', paddingHorizontal: 20, paddingTop: 12, fontSize: 14, lineHeight: 20 }}>
        Drag and pinch to choose what the card shows.{'\n'}The photo itself isn't changed.
      </Text>
      <View onLayout={onLayout} style={{ flex: 1, overflow: 'hidden' }} {...responder.panHandlers} accessibilityLabel="Photo. Drag to move it, pinch to zoom.">
        {uri && m ? <Image pointerEvents="none" source={{ uri }} style={{ position: 'absolute', left: m.tx, top: m.ty, width: photo.width * m.scale, height: photo.height * m.scale }} /> : null}
        {m ? (
          <>
            <View pointerEvents="none" style={[dim, { left: 0, right: 0, top: 0, height: m.top }]} />
            <View pointerEvents="none" style={[dim, { left: 0, right: 0, top: m.bottom, bottom: 0 }]} />
            <View pointerEvents="none" style={[dim, { left: 0, width: m.left, top: m.top, height: m.bottom - m.top }]} />
            <View pointerEvents="none" style={[dim, { left: m.right, right: 0, top: m.top, height: m.bottom - m.top }]} />
            <View pointerEvents="none" style={{ position: 'absolute', left: m.left, top: m.top, width: m.right - m.left, height: m.bottom - m.top, borderWidth: 2, borderColor: '#FFFFFF' }} />
          </>
        ) : null}
        {!uri ? <ActivityIndicator color="#FFFFFF" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} /> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 14 }}>
        <BarButton title="Cancel" onPress={nav.pop} />
        <BarButton
          title="Whole photo"
          onPress={() => {
            store.setCrop(photo.id, null);
            nav.pop();
          }}
        />
        <BarButton
          title="Done"
          color={t.accent}
          textColor={t.onAccent}
          disabled={!m || !uri}
          onPress={() => {
            if (m) store.setCrop(photo.id, m.crop());
            nav.pop();
          }}
        />
      </View>
    </View>
  );
}

function BarButton({ title, onPress, color = '#26272E', textColor = '#F2F2F5', disabled }: { title: string; onPress: () => void; color?: string; textColor?: string; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ flex: 1, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: color, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 })}
    >
      <Text numberOfLines={1} style={{ color: textColor, fontWeight: '700', fontSize: 15 }}>
        {title}
      </Text>
    </Pressable>
  );
}
