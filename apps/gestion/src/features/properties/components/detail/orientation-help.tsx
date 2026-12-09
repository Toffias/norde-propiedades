import { FieldHelp } from '../../../shared/components/field-help';

/** Cómo averiguar la orientación de una propiedad sin herramientas técnicas. */
export function OrientationHelp() {
  return (
    <FieldHelp title="¿Cómo sé la orientación?">
      <p>Es hacia dónde miran las ventanas principales (el living o el balcón).</p>
      <ul className="list-disc space-y-1.5 pl-4">
        <li>
          <span className="font-medium text-foreground">En la propiedad:</span> pará frente a la
          ventana, mirá hacia afuera y fijate en la brújula del celular.
        </li>
        <li>
          <span className="font-medium text-foreground">Por el sol:</span> sol a la mañana = Este ·
          a la tarde = Oeste · casi todo el día = Norte · poco sol = Sur.
        </li>
        <li>
          <span className="font-medium text-foreground">Desde Google Maps:</span> el Norte está
          arriba. Si es al frente, mira hacia la calle; si es contrafrente, para el lado opuesto.
        </li>
      </ul>
    </FieldHelp>
  );
}
