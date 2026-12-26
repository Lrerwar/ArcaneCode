using System;
using System.Collections.Generic;

public class Mago
{
    private int mana = 100;
    private int vida = 50;

    public void Lancar()
    {
        if (PodeLancar()) mana -= 10;
        Console.WriteLine($"Mana: {mana}");
    }

    private bool PodeLancar() => mana >= 10;

    public void Curar() { this.vida += 5; Lancar(); }
}
